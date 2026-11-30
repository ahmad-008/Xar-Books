import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { getStripe } from "../config/stripe";
import { Order } from "../models/Order";
import { markOrderRefunded, releaseOrder } from "../utils/orderPayment";
import { emailOrderCancelled, emailOrderPlaced, emailOrderRefunded, emailSellersCancelled } from "../utils/orderEmails";

const reject = (message: string) => NextResponse.json({ success: false, message }, { status: 400 });

export const stripeWebhook = async (req: NextRequest) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) {
        throw new Error("STRIPE_WEBHOOK_SECRET is missing from .env.local");
    }

    const signature = req.headers.get("stripe-signature");
    if (!signature) {
        return reject("Missing Stripe signature");
    }

    const body = await req.text();

    let event: Stripe.Event;
    try {
        event = getStripe().webhooks.constructEvent(body, signature, secret);
    } catch (error) {
        console.error("Stripe webhook rejected:", error instanceof Error ? error.message : error);
        return reject("Invalid Stripe signature");
    }

    if (event.type === "checkout.session.completed" && event.data.object.payment_status === "paid") {
        const session = event.data.object;
        const paymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
        const paid = await Order.findOneAndUpdate(
            { stripeSessionId: session.id, paymentStatus: "pending" },
            { $set: { paymentStatus: "paid", paymentIntentId } }
        );
        if (paid) await emailOrderPlaced(paid.id);
    }

    if (event.type === "checkout.session.expired") {
        const order = await Order.findOne({ stripeSessionId: event.data.object.id });
        if (order) {
            await releaseOrder(order._id);
        }
    }

    if (event.type === "charge.refunded" && event.data.object.refunded){
        const intent = event.data.object.payment_intent;
        const paymentIntentId = typeof intent === "string" ? intent : intent?.id;
        const refunded = paymentIntentId ? await markOrderRefunded(paymentIntentId) : null;
        if (refunded?.cancelled) await Promise.all([emailOrderCancelled(refunded.orderId), emailSellersCancelled(refunded.orderId)]);
        else if (refunded) await emailOrderRefunded(refunded.orderId);
    }

    return NextResponse.json({ received: true });
};
