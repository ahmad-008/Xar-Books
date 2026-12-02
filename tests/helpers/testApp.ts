import jwt from "jsonwebtoken";
import mongoose, { Types } from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll } from "vitest";
import { connectDB } from "@/server/config/db";
import "@/server/models";

export const sentEmails: { to: string; subject: string; html: string }[] = [];
export const failingEmails = new Set<string>();

export const fakeSendEmail = async (to: string, subject: string, html: string) => {
    if (failingEmails.has(to)) throw new Error("SMTP down");
    sentEmails.push({ to, subject, html });
};

let server: MongoMemoryReplSet;

export const setupTestDatabase = () => {
    beforeAll(async () => {
        server = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
        process.env.MONGODB_URI = server.getUri();
        process.env.JWT_SECRET = "test-jwt-secret";
        process.env.STRIPE_SECRET_KEY = "sk_test_not_real";
        process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_secret";
        process.env.CRON_SECRET = "test-cron-secret";
        process.env.FRONTEND_URL = "http://xarbooks.test";
        await connectDB();
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    }, 120_000);

    afterEach(async () => {
        sentEmails.length = 0;
        failingEmails.clear();
        const collections = await mongoose.connection.db!.collections();
        await Promise.all(collections.map((collection) => collection.deleteMany({})));
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await server?.stop();
    });
};

type Handler = (req: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

interface CallOptions {
    method?: string;
    path?: string;
    as?: Types.ObjectId;
    body?: unknown;
    params?: Record<string, string>;
    headers?: Record<string, string>;
}

export const call = async (handler: Handler, { method = "GET", path = "/api/test", as, body, params = {}, headers = {} }: CallOptions = {}) => {
    const token = as && jwt.sign({ userId: as.toString(), tokenVersion: 0 }, process.env.JWT_SECRET!, { expiresIn: "15m" });
    const req = new NextRequest(`http://xarbooks.test${path}`, {
        method,
        headers: { "content-type": "application/json", ...(token ? { cookie: `token=${token}` } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const res = await handler(req, { params: Promise.resolve(params) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
};

const db = () => mongoose.connection.db!;
const DAY = 24 * 60 * 60 * 1000;
export const daysAgo = (days: number) => new Date(Date.now() - days * DAY);

export const makeUser = async (name: string, extra: Record<string, unknown> = {}) => {
    const _id = new Types.ObjectId();
    await db().collection("users").insertOne({
        _id, name, email: `${name.toLowerCase().replace(/\s+/g, "-")}@example.test`, password: "x",
        role: "user", tokenVersion: 0, isEmailVerified: true, isBlocked: false, agreeTerms: true, createdAt: new Date(), ...extra,
    });
    return _id;
};

export const makeProduct = async (seller: Types.ObjectId, title: string, price = 10, extra: Record<string, unknown> = {}) => {
    const _id = new Types.ObjectId();
    await db().collection("products").insertOne({
        _id, seller, title, subject: "Maths", category: "Exam/Test Preparation Books", condition: "Good", classType: "SAT",
        price: price * 2, finalPrice: price, shippingCharge: 1, images: ["https://example.test/book.jpg"], isSold: false, createdAt: new Date(), ...extra,
    });
    return _id;
};

export const address = { fullName: "Test Buyer", phone: "03001234567", addressLine1: "1 Street", city: "Lahore", state: "Punjab", postalCode: "54000", country: "Pakistan" };

type ItemSpec = [seller: Types.ObjectId, title: string, price: number, status?: string];

export const makeOrder = async (buyer: Types.ObjectId, items: ItemSpec[], extra: Record<string, unknown> = {}) => {
    const _id = new Types.ObjectId();
    const list = [];
    for (const [seller, title, price, status = "processing"] of items) {
        const product = await makeProduct(seller, title, price, { isSold: status !== "cancelled" });
        list.push({ product, seller, title, image: "https://example.test/book.jpg", price, shippingCharge: 1, status });
    }
    const active = list.filter((item) => item.status !== "cancelled");
    const itemsTotal = active.reduce((sum, item) => sum + item.price, 0);
    await db().collection("orders").insertOne({
        _id, buyer, items: list, shippingAddress: address, itemsTotal, shippingTotal: active.length, totalAmount: itemsTotal + active.length,
        paymentMethod: "COD", paymentStatus: "pending", orderStatus: "processing", createdAt: new Date(), ...extra,
    });
    return _id.toString();
};

export const findOrder = (id: string) => db().collection("orders").findOne({ _id: new Types.ObjectId(id) });
export const findProduct = (id: Types.ObjectId) => db().collection("products").findOne({ _id: id });
export const collection = (name: string) => db().collection(name);

export const emailsTo = (name: string) => sentEmails.filter((email) => email.to.startsWith(name.toLowerCase().replace(/\s+/g, "-") + "@"));
export const subjects = () => sentEmails.map((email) => `${email.to.split("@")[0]}: ${email.subject}`).sort();
