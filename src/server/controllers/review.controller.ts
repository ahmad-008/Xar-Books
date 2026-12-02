import { isValidObjectId, Types } from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { Order } from "../models/Order";
import { Review } from "../models/Review";
import { User } from "../models/User";
import { AppError } from "../utils/AppError";
import { requireUserId } from "../utils/auth";
import { Params, readJson } from "../utils/http";

export const createReview = async (req: NextRequest) => {
    const buyerId = await requireUserId(req);
    const body = await readJson(req);
    const { comment = "" } = body;
    const orderId = String(body.orderId);
    const sellerId = String(body.sellerId);
    const rating = Number(body.rating);

    if (!isValidObjectId(orderId) || !isValidObjectId(sellerId)) {
        throw new AppError("Order not found", 404);
    }
    if (typeof body.rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new AppError("Choose a rating from 1 to 5 stars", 400);
    }
    if (typeof comment !== "string" || comment.trim().length > 500) {
        throw new AppError("Comment must be at most 500 characters", 400);
    }

    const order = await Order.findOne({ _id: orderId, buyer: buyerId });
    if (!order) {
        throw new AppError("Order not found", 404);
    }
    const delivered = order.items.some((item) => item.seller.toString() === sellerId && item.status === "delivered");
    if (!delivered) {
        throw new AppError("You can review a seller after their books are delivered", 400);
    }

    const exists = await Review.exists({ order: orderId, seller: sellerId });
    if (exists) {
        throw new AppError("You already reviewed this seller for this order", 400);
    }

    try {
        await Review.create({ order: orderId, seller: sellerId, buyer: buyerId, rating, comment: comment.trim() });
    } catch (error) {
        if ((error as { code?: number }).code === 11000) {
            throw new AppError("You already reviewed this seller for this order", 400);
        }
        throw error;
    }

    return NextResponse.json({ success: true, message: "Thanks for your review" }, { status: 201 });
};

export const getMyReviews = async (req: NextRequest) => {
    const reviews = await Review.find({ buyer: await requireUserId(req) }).select("order seller rating").lean();
    return NextResponse.json({ success: true, data: reviews });
};

export const getSellerReviews = async (req: NextRequest, { id }: Params) => {
    if (!isValidObjectId(id)) {
        throw new AppError("Seller not found", 404);
    }

    const seller = await User.findOne({ _id: id, isBlocked: { $ne: true } }).select("name createdAt").lean();
    if (!seller) {
        throw new AppError("Seller not found", 404);
    }
    const limit = Math.min(50, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get("limit"))) || 10));

    const [summary, reviews] = await Promise.all([
        Review.aggregate<{ average: number; count: number }>([
            { $match: { seller: new Types.ObjectId(id), hidden: { $ne: true } } },
            { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
        ]),
        Review.find({ seller: id, hidden: { $ne: true } }).sort({ createdAt: -1 }).limit(limit).populate("buyer", "name").lean(),
    ]);

    return NextResponse.json({
        success: true,
        data: {
            sellerName: seller.name,
            memberSince: (seller as { createdAt?: Date }).createdAt,
            average: summary[0] ? Math.round(summary[0].average * 10) / 10 : 0,
            count: summary[0]?.count ?? 0,
            reviews: reviews.map((review) => ({
                _id: review._id,
                rating: review.rating,
                comment: review.comment,
                createdAt: (review as { createdAt?: Date }).createdAt,
                buyerName: ((review.buyer as unknown as { name?: string } | null)?.name ?? "Buyer").split(" ")[0],
            })),
        },
    });
};

export const getLatestReviews = async () => {
    const reviews = await Review.find({ comment: { $ne: "" }, hidden: { $ne: true } })
        .sort({ createdAt: -1 })
        .limit(20)
        .populate("buyer", "name isBlocked")
        .populate("seller", "name isBlocked")
        .lean();

    type Person = { _id: Types.ObjectId; name: string; isBlocked?: boolean } | null;
    const visible = reviews
        .filter((review) => {
            const buyer = review.buyer as unknown as Person;
            const seller = review.seller as unknown as Person;
            return buyer && seller && !buyer.isBlocked && !seller.isBlocked;
        })
        .slice(0, 6)
        .map((review) => {
            const seller = review.seller as unknown as NonNullable<Person>;
            return {
                _id: review._id,
                rating: review.rating,
                comment: review.comment,
                createdAt: (review as { createdAt?: Date }).createdAt,
                buyerName: (review.buyer as unknown as NonNullable<Person>).name.split(" ")[0],
                sellerId: seller._id,
                sellerName: seller.name,
            };
        });

    return NextResponse.json({ success: true, data: visible });
};
