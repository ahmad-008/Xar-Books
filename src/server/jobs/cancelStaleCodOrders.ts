import mongoose, {Types} from "mongoose";
import {connectDB} from "../config/db";
import {Order} from "../models/Order";
import {Product} from "../models/Product";
import {emailOrderCancelled, emailSellersCancelled} from "../utils/orderEmails";

const STALE_DAYS = 7;

export const OPEN_COD_ORDER = {
    paymentMethod: "COD",
    paymentStatus: "pending",
    orderStatus: "processing",
    "items.status" : {$nin: ["shipped", "delivered"]},
} as const;

export const cancelCodOrder = (id: Types.ObjectId | string) => 
    mongoose.connection.transaction(async (session)=> {
        const order = await Order.findOneAndUpdate(
        {_id: id, ...OPEN_COD_ORDER},
        {$set: {orderStatus: "cancelled", paymentStatus: "failed", "items.$[].status": "cancelled"}},
        {session}
        );
        if (!order) return null;

        const stillHeld = order.items.filter((item)=> item.status !== "cancelled");
        await Product.updateMany({_id: {$in: stillHeld.map((item)=> item.product)}}, {$set: {isSold: false}}, {session});
        return stillHeld.map((item)=> item.seller.toString());
    });

export const cancelStaleCodOrders = async () => {
    await connectDB();

    const cutoff = new Date(Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000);

    const orders = await Order.find({...OPEN_COD_ORDER, createdAt: {$lt: cutoff}}).select("_id");

    const reason = `because it wasn't shipped within ${STALE_DAYS} days`;
    let cancelled = 0;
    for (const {_id} of orders){
        const sellers = await cancelCodOrder(_id);
        if (!sellers) continue;
        cancelled++;
        await Promise.all([
            emailOrderCancelled(_id.toString(), reason),
            emailSellersCancelled(_id.toString(), reason, sellers),
        ]);
    }
    return cancelled;

};    