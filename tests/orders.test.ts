import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { address, call, collection, daysAgo, emailsTo, failingEmails, findOrder, findProduct, makeOrder, makeProduct, makeUser, sentEmails, subjects, setupTestDatabase } from "./helpers/testApp";
import { POST as placeOrder } from "@/app/api/orders/route";
import { POST as buyerCancel } from "@/app/api/orders/[id]/cancel/route";
import { PATCH as shipItems } from "@/app/api/orders/selling/[id]/route";
import { POST as rejectItems } from "@/app/api/orders/selling/[id]/reject/route";
import { POST as adminCancel } from "@/app/api/admin/orders/[id]/cancel/route";
import { GET as runCron } from "@/app/api/cron/orders/route";
import { POST as stripeWebhook } from "@/app/api/webhooks/stripe/route";

vi.mock("@/server/utils/sendEmail", async () => {
    const { fakeSendEmail } = await import("./helpers/testApp");
    return { sendEmail: fakeSendEmail };
});

setupTestDatabase();

const webhook = (type: string, object: Record<string, unknown>, secret = process.env.STRIPE_WEBHOOK_SECRET!) => {
    const payload = JSON.stringify({ id: "evt_test", object: "event", type, data: { object } });
    const signature = new Stripe("sk_test_not_real").webhooks.generateTestHeaderString({ payload, secret });
    return call(stripeWebhook, { method: "POST", body: payload, headers: { "stripe-signature": signature } });
};

describe("placing a cash-on-delivery order", () => {
    it("emails the buyer and each seller only their own books, with titles escaped", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const books = [await makeProduct(sellerA, "A <b>bold</b> & co", 10), await makeProduct(sellerA, "A2", 8), await makeProduct(sellerB, "B1", 6)];
        await collection("carts").insertOne({ user: buyer, items: books });

        const res = await call(placeOrder, { method: "POST", as: buyer, body: { paymentMethod: "COD", shippingAddress: address } });

        expect(res.status).toBe(201);
        expect(subjects()).toEqual([
            expect.stringMatching(/^buyer: Order #\w{6} confirmed$/),
            "seller-a: You sold 2 books on Xar Books",
            "seller-b: You sold a book on Xar Books",
        ]);
        const toA = emailsTo("Seller A")[0].html;
        expect(toA).toContain("A &lt;b&gt;bold&lt;/b&gt; &amp; co");
        expect(toA).not.toContain("B1");
        expect(toA).not.toContain(address.phone);
        expect(emailsTo("Buyer")[0].html).toContain("Total: $27.00 (cash on delivery)");
    });

    it("still places the order when an email fails to send", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        await collection("carts").insertOne({ user: buyer, items: [await makeProduct(seller, "Book", 5)] });
        failingEmails.add("buyer@example.test");

        const res = await call(placeOrder, { method: "POST", as: buyer, body: { paymentMethod: "COD", shippingAddress: address } });

        expect(res.status).toBe(201);
        expect(subjects()).toEqual(["seller-a: You sold a book on Xar Books"]);
    });
});

describe("shipping and rejecting", () => {
    it("emails the buyer once, when the whole order has shipped", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10], [sellerB, "B1", 6]]);

        await call(shipItems, { method: "PATCH", as: sellerA, params: { id }, body: { status: "shipped" } });
        expect(sentEmails).toHaveLength(0);

        await call(shipItems, { method: "PATCH", as: sellerB, params: { id }, body: { status: "shipped" } });
        expect(subjects()).toEqual([expect.stringMatching(/^buyer: Order #\w{6} has shipped$/)]);

        const again = await call(shipItems, { method: "PATCH", as: sellerB, params: { id }, body: { status: "shipped" } });
        expect(again.status).toBe(400);
        expect(sentEmails).toHaveLength(1);
    });

    it("tells the buyer about a partial rejection, then a full one", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10], [sellerB, "B1", 6]]);

        await call(rejectItems, { method: "POST", as: sellerA, params: { id } });
        expect(subjects()).toEqual([expect.stringMatching(/^buyer: Part of order #\w{6} was cancelled$/)]);
        expect(sentEmails[0].html).toContain("New total: $7.00");
        expect(sentEmails[0].html).not.toContain("B1");

        sentEmails.length = 0;
        await call(rejectItems, { method: "POST", as: sellerB, params: { id } });
        expect(subjects()).toEqual([expect.stringMatching(/^buyer: Order #\w{6} was cancelled$/)]);
        expect(sentEmails[0].html).toContain("don't need to pay");
    });

    it("sets the shipped date when a rejection leaves only shipped books", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10], [sellerB, "B1", 6, "shipped"]]);

        await call(rejectItems, { method: "POST", as: sellerA, params: { id } });

        const order = await findOrder(id);
        expect(order?.orderStatus).toBe("shipped");
        expect(order?.shippedAt).toBeInstanceOf(Date);
        expect(subjects()).toEqual([
            expect.stringMatching(/^buyer: Order #\w{6} has shipped$/),
            expect.stringMatching(/^buyer: Part of order #\w{6} was cancelled$/),
        ]);
    });
});

describe("cancelling", () => {
    it("tells sellers when the buyer cancels, skipping a seller who already rejected", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const sellerC = await makeUser("Seller C");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10], [sellerA, "A2", 4], [sellerB, "B1", 6], [sellerC, "C1", 3, "cancelled"]]);

        const res = await call(buyerCancel, { method: "POST", as: buyer, params: { id } });

        expect(res.status).toBe(200);
        expect(subjects()).toEqual([
            expect.stringMatching(/^seller-a: Order #\w{6} was cancelled: please don't ship$/),
            expect.stringMatching(/^seller-b: Order #\w{6} was cancelled: please don't ship$/),
        ]);
        expect(emailsTo("Seller A")[0].html).toContain("was cancelled by the buyer, so please don't ship these books");
        expect(emailsTo("Seller B")[0].html).toContain("It's back on sale");
    });

    it("doesn't email sellers about an unpaid card order", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const id = await makeOrder(buyer, [[seller, "A1", 10]], { paymentMethod: "Card" });

        await call(buyerCancel, { method: "POST", as: buyer, params: { id } });

        expect((await findOrder(id))?.paymentStatus).toBe("failed");
        expect(sentEmails).toHaveLength(0);
    });

    it("emails the buyer and the active sellers when the admin cancels", async () => {
        const admin = await makeUser("Admin", { role: "admin" });
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10, "cancelled"], [sellerB, "B1", 6]]);

        const res = await call(adminCancel, { method: "POST", as: admin, params: { id } });

        expect(res.status).toBe(200);
        expect(subjects()).toEqual([
            expect.stringMatching(/^buyer: Order #\w{6} was cancelled$/),
            expect.stringMatching(/^seller-b: Order #\w{6} was cancelled: please don't ship$/),
        ]);
    });

    it("doesn't let a normal user use the admin cancel", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const id = await makeOrder(buyer, [[seller, "A1", 10]]);

        const res = await call(adminCancel, { method: "POST", as: buyer, params: { id } });

        expect(res.status).toBe(403);
        expect((await findOrder(id))?.orderStatus).toBe("processing");
    });
});

describe("daily job", () => {
    it("needs the cron secret", async () => {
        expect((await call(runCron)).status).toBe(401);
        expect((await call(runCron, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    });

    it("cancels stale cash-on-delivery orders and emails buyer and seller with the reason", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const stale = await makeOrder(buyer, [[sellerA, "A1", 10, "cancelled"], [sellerB, "B1", 6]], { createdAt: daysAgo(8) });
        const fresh = await makeOrder(buyer, [[sellerB, "B2", 6]], { createdAt: daysAgo(2) });

        const res = await call(runCron, { headers: { authorization: "Bearer test-cron-secret" } });

        expect(res.body.data).toEqual({ cancelled: 1, confirmed: 0 });
        expect((await findOrder(fresh))?.orderStatus).toBe("processing");
        const order = await findOrder(stale);
        expect(order?.orderStatus).toBe("cancelled");
        expect((await findProduct(order!.items[1].product))?.isSold).toBe(false);
        expect(subjects()).toEqual([
            expect.stringMatching(/^buyer: Order #\w{6} was cancelled$/),
            expect.stringMatching(/^seller-b: Order #\w{6} was cancelled: please don't ship$/),
        ]);
        expect(emailsTo("Buyer")[0].html).toContain("because it wasn't shipped within 7 days");
    });

    it("auto-confirms orders shipped more than 14 days ago", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const old = await makeOrder(buyer, [[seller, "A1", 10, "shipped"]], { orderStatus: "shipped", shippedAt: daysAgo(15) });
        const recent = await makeOrder(buyer, [[seller, "A2", 10, "shipped"]], { orderStatus: "shipped", shippedAt: daysAgo(3) });

        const res = await call(runCron, { headers: { authorization: "Bearer test-cron-secret" } });

        expect(res.body.data).toEqual({ cancelled: 0, confirmed: 1 });
        expect((await findOrder(old))?.orderStatus).toBe("delivered");
        expect((await findOrder(recent))?.orderStatus).toBe("shipped");
    });
});

describe("Stripe webhooks", () => {
    it("rejects a bad signature", async () => {
        const res = await webhook("charge.refunded", { object: "charge" }, "whsec_wrong");
        expect(res.status).toBe(400);
    });

    it("marks a card order paid once and sends the order emails once", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const id = await makeOrder(buyer, [[seller, "A1", 10]], { paymentMethod: "Card", stripeSessionId: "cs_test_1" });
        const session = { object: "checkout.session", id: "cs_test_1", payment_status: "paid", payment_intent: "pi_test_1" };

        await webhook("checkout.session.completed", session);
        await webhook("checkout.session.completed", session);

        const order = await findOrder(id);
        expect(order?.paymentStatus).toBe("paid");
        expect(order?.paymentIntentId).toBe("pi_test_1");
        expect(subjects()).toEqual([expect.stringMatching(/^buyer: Order #\w{6} confirmed$/), "seller-a: You sold a book on Xar Books"]);
    });

    it("cancels an unshipped order refunded from the dashboard and emails buyer and sellers once", async () => {
        const buyer = await makeUser("Buyer");
        const sellerA = await makeUser("Seller A");
        const sellerB = await makeUser("Seller B");
        const id = await makeOrder(buyer, [[sellerA, "A1", 10], [sellerB, "B1", 6]], { paymentMethod: "Card", paymentStatus: "paid", paymentIntentId: "pi_test_2" });
        const charge = { object: "charge", refunded: true, payment_intent: "pi_test_2" };

        await webhook("charge.refunded", charge);
        await webhook("charge.refunded", charge);

        const order = await findOrder(id);
        expect([order?.orderStatus, order?.paymentStatus]).toEqual(["cancelled", "refunded"]);
        expect((await findProduct(order!.items[0].product))?.isSold).toBe(false);
        expect(subjects()).toEqual([
            expect.stringMatching(/^buyer: Order #\w{6} was cancelled$/),
            expect.stringMatching(/^seller-a: Order #\w{6} was cancelled: please don't ship$/),
            expect.stringMatching(/^seller-b: Order #\w{6} was cancelled: please don't ship$/),
        ]);
        expect(emailsTo("Buyer")[0].html).toContain("$18.00 has been refunded");
        expect(emailsTo("Seller A")[0].html).not.toContain("refunded");
    });

    it("only sends a refund email when the order already shipped", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const id = await makeOrder(buyer, [[seller, "A1", 8, "shipped"]], { paymentMethod: "Card", paymentStatus: "paid", orderStatus: "shipped", shippedAt: new Date(), paymentIntentId: "pi_test_3" });

        await webhook("charge.refunded", { object: "charge", refunded: true, payment_intent: "pi_test_3" });

        const order = await findOrder(id);
        expect([order?.orderStatus, order?.paymentStatus]).toEqual(["shipped", "refunded"]);
        expect(subjects()).toEqual([expect.stringMatching(/^buyer: Refund for order #\w{6}$/)]);
    });

    it("ignores partial refunds", async () => {
        const buyer = await makeUser("Buyer");
        const seller = await makeUser("Seller A");
        const id = await makeOrder(buyer, [[seller, "A1", 8]], { paymentMethod: "Card", paymentStatus: "paid", paymentIntentId: "pi_test_4" });

        await webhook("charge.refunded", { object: "charge", refunded: false, payment_intent: "pi_test_4" });

        expect((await findOrder(id))?.paymentStatus).toBe("paid");
        expect(sentEmails).toHaveLength(0);
    });
});
