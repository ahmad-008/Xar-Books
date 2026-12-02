import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { call, collection, makeOrder, makeProduct, makeUser, setupTestDatabase } from "./helpers/testApp";
import { POST as createReview } from "@/app/api/reviews/route";
import { GET as myReviews } from "@/app/api/reviews/mine/route";
import { GET as latestReviews } from "@/app/api/reviews/latest/route";
import { GET as sellerReviews } from "@/app/api/sellers/[id]/reviews/route";
import { GET as adminReviews } from "@/app/api/admin/reviews/route";
import { PATCH as setHidden } from "@/app/api/admin/reviews/[id]/route";
import { GET as listProducts } from "@/app/api/products/route";

vi.mock("@/server/utils/sendEmail", () => ({ sendEmail: async () => {} }));

setupTestDatabase();

const setup = async () => {
    const buyer = await makeUser("Ali Khan");
    const seller = await makeUser("Seller A");
    const other = await makeUser("Seller B");
    const orderId = await makeOrder(buyer, [[seller, "A1", 10, "delivered"], [other, "B1", 6, "shipped"]], { orderStatus: "shipped" });
    return { buyer, seller, other, orderId };
};

const review = (as: Types.ObjectId | undefined, body: Record<string, unknown>) => call(createReview, { method: "POST", as, body });
const publicReviews = (seller: Types.ObjectId) => call(sellerReviews, { params: { id: seller.toString() }, path: `/api/sellers/${seller}/reviews` });

describe("leaving a review", () => {
    it("lets the buyer review a delivered seller once", async () => {
        const { buyer, seller, orderId } = await setup();
        const body = { orderId, sellerId: seller.toString(), rating: 4, comment: "  <b>Great</b> condition  " };

        expect((await review(buyer, body)).status).toBe(201);
        expect((await review(buyer, { ...body, rating: 1 })).body.message).toBe("You already reviewed this seller for this order");
        expect(await collection("reviews").countDocuments()).toBe(1);
        expect((await collection("reviews").findOne())?.comment).toBe("<b>Great</b> condition");
    });

    it("keeps only one review when two arrive at the same time", async () => {
        const { buyer, seller, orderId } = await setup();
        const body = { orderId, sellerId: seller.toString(), rating: 5 };

        const results = await Promise.all([review(buyer, body), review(buyer, body), review(buyer, body)]);

        expect(results.filter((res) => res.status === 201)).toHaveLength(1);
        expect(await collection("reviews").countDocuments()).toBe(1);
    });

    it("rejects reviews that break the rules", async () => {
        const { buyer, seller, other, orderId } = await setup();
        const stranger = await makeUser("Stranger");
        const ok = { orderId, sellerId: seller.toString(), rating: 5 };

        expect((await review(undefined, ok)).status).toBe(401);
        expect((await review(stranger, ok)).status).toBe(404);
        expect((await review(buyer, { ...ok, sellerId: other.toString() })).body.message).toBe("You can review a seller after their books are delivered");
        for (const rating of [0, 6, 4.5, "5", null]) {
            expect((await review(buyer, { ...ok, rating })).status).toBe(400);
        }
        expect((await review(buyer, { ...ok, comment: "x".repeat(501) })).status).toBe(400);
        expect((await review(buyer, { ...ok, orderId: "not-an-id" })).status).toBe(404);
        expect(await collection("reviews").countDocuments()).toBe(0);
    });
});

describe("showing reviews", () => {
    it("shows the seller's average and only the buyer's first name", async () => {
        const { buyer, seller, orderId } = await setup();
        await review(buyer, { orderId, sellerId: seller.toString(), rating: 4, comment: "Nice" });

        const res = await publicReviews(seller);

        expect(res.body.data).toMatchObject({ sellerName: "Seller A", average: 4, count: 1 });
        expect(res.body.data.reviews[0]).toMatchObject({ buyerName: "Ali", comment: "Nice", rating: 4 });
        expect(JSON.stringify(res.body)).not.toContain("example.test");
        expect(JSON.stringify(res.body)).not.toContain(buyer.toString());
    });

    it("returns 404 for unknown and blocked sellers", async () => {
        const blocked = await makeUser("Blocked Seller", { isBlocked: true });
        expect((await publicReviews(new Types.ObjectId())).status).toBe(404);
        expect((await publicReviews(blocked)).status).toBe(404);
        expect((await call(sellerReviews, { params: { id: "abc" } })).status).toBe(404);
    });

    it("lists the buyer's own reviews only for them", async () => {
        const { buyer, seller, orderId } = await setup();
        await review(buyer, { orderId, sellerId: seller.toString(), rating: 3 });

        expect((await call(myReviews)).status).toBe(401);
        expect((await call(myReviews, { as: seller })).body.data).toEqual([]);
        expect((await call(myReviews, { as: buyer })).body.data).toHaveLength(1);
    });

    it("shows the latest reviews with comments on the homepage, skipping blocked users", async () => {
        const { buyer, seller, orderId } = await setup();
        await review(buyer, { orderId, sellerId: seller.toString(), rating: 5, comment: "Lovely" });
        const quiet = await makeUser("Quiet Buyer");
        const quietOrder = await makeOrder(quiet, [[seller, "A2", 4, "delivered"]], { orderStatus: "delivered" });
        await review(quiet, { orderId: quietOrder, sellerId: seller.toString(), rating: 2 });

        const res = await call(latestReviews);
        expect(res.body.data).toHaveLength(1);
        expect(res.body.data[0]).toMatchObject({ comment: "Lovely", buyerName: "Ali", sellerName: "Seller A" });

        await collection("users").updateOne({ _id: buyer }, { $set: { isBlocked: true } });
        expect((await call(latestReviews)).body.data).toHaveLength(0);
    });

    it("filters books by seller", async () => {
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        await makeProduct(sellerA, "A1");
        await makeProduct(sellerA, "A2");
        await makeProduct(sellerB, "B1");

        const res = await call(listProducts, { path: `/api/products?seller=${sellerA}` });
        expect(res.body.pagination.total).toBe(2);
        expect((await call(listProducts, { path: "/api/products?seller=abc" })).status).toBe(404);
    });
});

describe("admin hiding reviews", () => {
    it("hides a review everywhere and can show it again", async () => {
        const admin = await makeUser("Admin", { role: "admin" });
        const { buyer, seller, orderId } = await setup();
        await review(buyer, { orderId, sellerId: seller.toString(), rating: 1, comment: "Spam spam" });
        const id = (await collection("reviews").findOne())!._id.toString();

        const hide = await call(setHidden, { method: "PATCH", as: admin, params: { id }, body: { hidden: true } });
        expect(hide.body.message).toBe("Review hidden");
        expect((await publicReviews(seller)).body.data).toMatchObject({ count: 0, average: 0, reviews: [] });
        expect((await call(latestReviews)).body.data).toHaveLength(0);
        expect((await call(adminReviews, { as: admin, path: "/api/admin/reviews?hidden=true" })).body.data).toHaveLength(1);
        expect(await collection("activitylogs").countDocuments({ action: "hide_review" })).toBe(1);

        await call(setHidden, { method: "PATCH", as: admin, params: { id }, body: { hidden: false } });
        expect((await publicReviews(seller)).body.data.count).toBe(1);
        expect(await collection("activitylogs").countDocuments({ action: "unhide_review" })).toBe(1);
    });

    it("is only for admins and validates input", async () => {
        const admin = await makeUser("Admin", { role: "admin" });
        const { buyer, seller, orderId } = await setup();
        await review(buyer, { orderId, sellerId: seller.toString(), rating: 5 });
        const id = (await collection("reviews").findOne())!._id.toString();

        expect((await call(adminReviews)).status).toBe(401);
        expect((await call(adminReviews, { as: seller })).status).toBe(403);
        expect((await call(setHidden, { method: "PATCH", as: seller, params: { id }, body: { hidden: true } })).status).toBe(403);
        expect((await call(setHidden, { method: "PATCH", as: admin, params: { id }, body: { hidden: "yes" } })).status).toBe(400);
        expect((await call(setHidden, { method: "PATCH", as: admin, params: { id: new Types.ObjectId().toString() }, body: { hidden: true } })).status).toBe(404);
        expect((await collection("reviews").findOne())?.hidden).toBe(false);
    });
});
