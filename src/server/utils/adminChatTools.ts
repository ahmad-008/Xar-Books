import { isValidObjectId } from "mongoose";
import { FunctionDeclaration, Type } from "@google/genai";
import { ActivityLog } from "../models/ActivityLog";
import { Order } from "../models/Order";
import { Product } from "../models/Product";
import { Review } from "../models/Review";
import { User } from "../models/User";
import { escapeRegex } from "../controllers/product.controller";

const DAY_MS = 24 * 60 * 60 * 1000;
const limitOf = (value: unknown, max = 20) => Math.min(max, Math.max(1, Math.floor(Number(value)) || 10));
const textOf = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 100) : "");

export const toolDeclarations: FunctionDeclaration[] = [
    {
        name: "get_store_stats",
        description: "Store totals: users, books for sale and sold, orders by status, paid revenue, and orders/revenue in the last N days.",
        parameters: {
            type: Type.OBJECT,
            properties: { days: { type: Type.NUMBER, description: "How many recent days to count orders and revenue for (default 7, max 365)" } },
        },
    },
    {
        name: "find_orders",
        description: "Find orders by order number (last 6 characters or full id), buyer email, status, or age.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                orderNumber: { type: Type.STRING, description: "Order id or its last 6 characters, like C041A3" },
                buyerEmail: { type: Type.STRING },
                status: { type: Type.STRING, enum: ["processing", "shipped", "delivered", "cancelled"] },
                olderThanDays: { type: Type.NUMBER },
                limit: { type: Type.NUMBER },
            },
        },
    },
    {
        name: "find_books",
        description: "Find books by title, author or seller name, for sale or sold. Can also rank sellers by books for sale.",
        parameters: {
            type: Type.OBJECT,
            properties: {
                search: { type: Type.STRING, description: "Words from the title or author" },
                sellerName: { type: Type.STRING },
                sold: { type: Type.BOOLEAN },
                topSellers: { type: Type.BOOLEAN, description: "Return sellers ranked by number of books for sale instead of books" },
                limit: { type: Type.NUMBER },
            },
        },
    },
    {
        name: "find_users",
        description: "Find users by name or email, with role, blocked status, orders placed and books listed.",
        parameters: {
            type: Type.OBJECT,
            properties: { search: { type: Type.STRING }, blockedOnly: { type: Type.BOOLEAN }, limit: { type: Type.NUMBER } },
        },
    },
    {
        name: "get_reviews",
        description: "Latest seller reviews, optionally only low ratings or only hidden ones.",
        parameters: {
            type: Type.OBJECT,
            properties: { maxRating: { type: Type.NUMBER }, hiddenOnly: { type: Type.BOOLEAN }, limit: { type: Type.NUMBER } },
        },
    },
    {
        name: "get_admin_activity",
        description: "Recent admin actions (removed books, blocked users, cancelled orders, hidden reviews...).",
        parameters: { type: Type.OBJECT, properties: { days: { type: Type.NUMBER }, limit: { type: Type.NUMBER } } },
    },
];

type Args = Record<string, unknown>;

const getStoreStats = async (args: Args) => {
    const days = Math.min(365, Math.max(1, Math.floor(Number(args.days)) || 7));
    const since = new Date(Date.now() - days * DAY_MS);
    const [users, forSale, sold, byStatus, revenue, recent] = await Promise.all([
        User.countDocuments(),
        Product.countDocuments({ isSold: false }),
        Product.countDocuments({ isSold: true }),
        Order.aggregate([{ $group: { _id: "$orderStatus", count: { $sum: 1 } } }]),
        Order.aggregate([{ $match: { paymentStatus: "paid" } }, { $group: { _id: null, total: { $sum: "$totalAmount" } } }]),
        Order.aggregate([
            { $match: { createdAt: { $gte: since } } },
            { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0] } } } },
        ]),
    ]);
    return {
        users, booksForSale: forSale, booksSold: sold,
        ordersByStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.count])),
        paidRevenueAllTime: revenue[0]?.total ?? 0,
        [`last${days}Days`]: { orders: recent[0]?.orders ?? 0, paidRevenue: recent[0]?.revenue ?? 0 },
    };
};

const findOrders = async (args: Args) => {
    const filter: Record<string, unknown> = {};
    const number = textOf(args.orderNumber).replace(/^#/, "").toLowerCase();
    if (number) {
        if (isValidObjectId(number)) filter._id = number;
        else if (/^[0-9a-f]{1,24}$/.test(number)) filter.$expr = { $regexMatch: { input: { $toString: "$_id" }, regex: `${number}$` } };
        else return { orders: [] };
    }
    const email = textOf(args.buyerEmail).toLowerCase();
    if (email) filter.buyer = (await User.findOne({ email }).select("_id"))?._id ?? null;
    if (typeof args.status === "string") filter.orderStatus = args.status;
    if (Number(args.olderThanDays) > 0) filter.createdAt = { $lt: new Date(Date.now() - Number(args.olderThanDays) * DAY_MS) };

    const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(limitOf(args.limit)).populate("buyer", "name email").populate("items.seller", "name").lean();
    return {
        orders: orders.map((order) => ({
            number: order._id.toString().slice(-6).toUpperCase(),
            adminLink: `/admin/orders/${order._id}`,
            createdAt: order.createdAt,
            buyer: order.buyer,
            status: order.orderStatus,
            payment: `${order.paymentMethod} / ${order.paymentStatus}`,
            total: order.totalAmount,
            items: order.items.map((item) => ({ title: item.title, price: item.price, status: item.status, seller: (item.seller as unknown as { name?: string } | null)?.name ?? "Deleted seller" })),
        })),
    };
};

const findBooks = async (args: Args) => {
    if (args.topSellers) {
        const top = await Product.aggregate([
            { $match: { isSold: false } },
            { $group: { _id: "$seller", books: { $sum: 1 } } },
            { $sort: { books: -1 } },
            { $limit: limitOf(args.limit, 10) },
            { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "seller" } },
        ]);
        return { topSellers: top.map((row) => ({ seller: row.seller[0]?.name ?? "Deleted seller", sellerLink: `/sellers/${row._id}`, booksForSale: row.books })) };
    }
    const filter: Record<string, unknown> = {};
    if (typeof args.sold === "boolean") filter.isSold = args.sold;
    const search = textOf(args.search);
    if (search) {
        const regex = new RegExp(escapeRegex(search), "i");
        filter.$or = [{ title: regex }, { author: regex }];
    }
    const sellerName = textOf(args.sellerName);
    if (sellerName) {
        const sellers = await User.find({ name: new RegExp(escapeRegex(sellerName), "i") }).select("_id").limit(20);
        filter.seller = { $in: sellers.map((s) => s._id) };
    }
    const [books, total] = await Promise.all([
        Product.find(filter).sort({ createdAt: -1 }).limit(limitOf(args.limit)).populate("seller", "name").lean(),
        Product.countDocuments(filter),
    ]);
    return {
        total,
        books: books.map((book) => ({
            title: book.title, author: book.author, price: book.finalPrice, sold: book.isSold,
            seller: (book.seller as unknown as { name?: string } | null)?.name ?? "Deleted seller",
            editLink: `/admin/books/${book._id}/edit`,
        })),
    };
};

const findUsers = async (args: Args) => {
    const filter: Record<string, unknown> = {};
    const search = textOf(args.search);
    if (search) {
        const regex = new RegExp(escapeRegex(search), "i");
        filter.$or = [{ name: regex }, { email: regex }];
    }
    if (args.blockedOnly) filter.isBlocked = true;
    const users = await User.find(filter).sort({ createdAt: -1 }).limit(limitOf(args.limit)).select("name email role isBlocked isEmailVerified createdAt").lean();
    return {
        users: await Promise.all(users.map(async (user) => ({
            name: user.name, email: user.email, role: user.role, blocked: user.isBlocked, emailVerified: user.isEmailVerified,
            joined: (user as { createdAt?: Date }).createdAt,
            ordersPlaced: await Order.countDocuments({ buyer: user._id }),
            booksForSale: await Product.countDocuments({ seller: user._id, isSold: false }),
        }))),
    };
};

const getReviews = async (args: Args) => {
    const filter: Record<string, unknown> = {};
    if (Number(args.maxRating) >= 1) filter.rating = { $lte: Number(args.maxRating) };
    if (args.hiddenOnly) filter.hidden = true;
    const reviews = await Review.find(filter).sort({ createdAt: -1 }).limit(limitOf(args.limit)).populate("buyer", "name").populate("seller", "name").lean();
    return {
        reviews: reviews.map((review) => ({
            rating: review.rating, comment: review.comment, hidden: review.hidden ?? false,
            buyer: (review.buyer as unknown as { name?: string } | null)?.name ?? "Deleted user",
            seller: (review.seller as unknown as { name?: string } | null)?.name ?? "Deleted seller",
            createdAt: (review as { createdAt?: Date }).createdAt,
        })),
        manageLink: "/admin/reviews",
    };
};

const getAdminActivity = async (args: Args) => {
    const days = Math.min(90, Math.max(1, Math.floor(Number(args.days)) || 7));
    const activity = await ActivityLog.find({ createdAt: { $gte: new Date(Date.now() - days * DAY_MS) } })
        .sort({ createdAt: -1 }).limit(limitOf(args.limit)).populate("admin", "name").lean();
    return {
        activity: activity.map((entry) => ({
            action: entry.action, label: entry.label,
            admin: (entry.admin as unknown as { name?: string } | null)?.name ?? "Deleted admin",
            at: (entry as { createdAt?: Date }).createdAt,
        })),
    };
};

const tools: Record<string, (args: Args) => Promise<unknown>> = {
    get_store_stats: getStoreStats,
    find_orders: findOrders,
    find_books: findBooks,
    find_users: findUsers,
    get_reviews: getReviews,
    get_admin_activity: getAdminActivity,
};

export const runTool = async (name: string, args: Args = {}) => {
    const tool = tools[name];
    if (!tool) return { error: `Unknown tool ${name}` };
    try {
        return await tool(args);
    } catch (error) {
        console.error(`Admin chat tool ${name} failed:`, error);
        return { error: "That lookup failed" };
    }
};
