import { Order } from "../models/Order";
import { User } from "../models/User";
import { sendEmail } from "./sendEmail";

const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

const money = (amount: number) => `$${amount.toFixed(2)}`;

const link = (path: string, text: string) => {
    const base = process.env.FRONTEND_URL;
    return base ? `<p><a href="${base}${path}">${text}</a></p>` : "";
};

const bookList = (items: { title: string; price: number }[]) =>
    `<ul>${items.map((item) => `<li>${escapeHtml(item.title)} (${money(item.price)})</li>`).join("")}</ul>`;

const loadOrder = async (orderId: string) => {
    const order = await Order.findById(orderId).lean();
    if (!order) return null;

    const ids = [order.buyer, ...order.items.map((item) => item.seller)];
    const users = await User.find({ _id: { $in: ids } }).select("name email").lean();
    const person = (id: { toString(): string }) => users.find((user) => user._id.toString() === id.toString());

    return { order, buyer: person(order.buyer), person, number: orderId.slice(-6) };
};

const logError = (error: unknown) => console.error("Order email failed:", error instanceof Error ? error.message : error);

const send = async (to: string | undefined, subject: string, html: string) => {
    if (!to) return;
    try {
        await sendEmail(to, subject, html);
        console.log("Order email sent:", subject);
    } catch (error) {
        logError(error);
    }
};

const safely = (task: () => Promise<void>) => task().catch(logError);

export const emailOrderPlaced = (orderId: string) =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, buyer, person, number } = data;

        const sellerIds = [...new Set(order.items.map((item) => item.seller.toString()))];

        await Promise.all([
            send(
                buyer?.email,
                `Order #${number} confirmed`,
                `<p>Hi ${escapeHtml(buyer?.name ?? "")},</p>
                 <p>Thanks for your order! The seller will ship it soon.</p>
                 ${bookList(order.items)}
                 <p>Total: ${money(order.totalAmount)} (${order.paymentMethod === "COD" ? "cash on delivery" : "paid by card"})</p>
                 ${link("/account/orders", "View your order")}`
            ),
            ...sellerIds.map((sellerId) => {
                const seller = person(sellerId);
                const items = order.items.filter((item) => item.seller.toString() === sellerId);
                return send(
                    seller?.email,
                    `You sold ${items.length === 1 ? "a book" : `${items.length} books`} on Xar Books`,
                    `<p>Hi ${escapeHtml(seller?.name ?? "")},</p>
                     <p>Good news! Order #${number} includes your ${items.length === 1 ? "book" : "books"}:</p>
                     ${bookList(items)}
                     <p>Ship to: ${escapeHtml(order.shippingAddress.fullName)}, ${escapeHtml(order.shippingAddress.city)}, ${escapeHtml(order.shippingAddress.country)}</p>
                     <p>Please ship it soon and mark it as shipped on your sales page.</p>
                     ${link("/account/sales", "Open your sales")}`
                );
            }),
        ]);
    });

export const emailOrderShipped = (orderId: string) =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, buyer, number } = data;

        await send(
            buyer?.email,
            `Order #${number} has shipped`,
            `<p>Hi ${escapeHtml(buyer?.name ?? "")},</p>
             <p>Your order is on its way:</p>
             ${bookList(order.items.filter((item) => item.status !== "cancelled"))}
             <p>When it arrives, please confirm it in your account.</p>
             ${link("/account/orders", "View your order")}`
        );
    });

const refundNote = (amount: number) =>
    `<p>${money(amount)} has been refunded to your card. It can take 5 to 10 business days to show.</p>`;

export const emailOrderCancelled = (orderId: string, reason = "") =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, buyer, number } = data;

        await send(
            buyer?.email,
            `Order #${number} was cancelled`,
            `<p>Hi ${escapeHtml(buyer?.name ?? "")},</p>
             <p>Your order was cancelled${reason ? ` ${reason}` : ""}:</p>
             ${bookList(order.items)}
             ${order.paymentStatus === "refunded" ? refundNote(order.totalAmount) : ""}
             ${link("/account/orders", "View your orders")}`
        );
    });

export const emailSellersCancelled = (orderId: string, reason = "", sellerIds?: string[]) =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, person, number } = data;
        if (order.paymentMethod === "Card" && order.paymentStatus !== "refunded") return;

        const sellers = sellerIds ?? order.items.filter((item) => item.status !== "cancelled").map((item) => item.seller.toString());

        await Promise.all(
            [...new Set(sellers)].map((sellerId) => {
                const seller = person(sellerId);
                const items = order.items.filter((item) => item.seller.toString() === sellerId);
                const one = items.length === 1;
                return send(
                    seller?.email,
                    `Order #${number} was cancelled: please don't ship`,
                    `<p>Hi ${escapeHtml(seller?.name ?? "")},</p>
                     <p>Order #${number} was cancelled${reason ? ` ${reason}` : ""}, so please don't ship ${one ? "this book" : "these books"}:</p>
                     ${bookList(items)}
                     <p>${one ? "It's" : "They're"} back on sale on Xar Books.</p>
                     ${link("/account/sales", "Open your sales")}`
                );
            })
        );
    });

export const emailOrderRefunded = (orderId: string) =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, buyer, number } = data;

        await send(
            buyer?.email,
            `Refund for order #${number}`,
            `<p>Hi ${escapeHtml(buyer?.name ?? "")},</p>
             <p>We refunded your order:</p>
             ${bookList(order.items.filter((item) => item.status !== "cancelled"))}
             ${refundNote(order.totalAmount)}
             ${link("/account/orders", "View your orders")}`
        );
    });

export const emailBooksRejected = (orderId: string, sellerId: string) =>
    safely(async () => {
        const data = await loadOrder(orderId);
        if (!data) return;
        const { order, buyer, number } = data;
        const rejected = order.items.filter((item) => item.seller.toString() === sellerId && item.status === "cancelled");
        const whole = order.orderStatus === "cancelled";

        await send(
            buyer?.email,
            whole ? `Order #${number} was cancelled` : `Part of order #${number} was cancelled`,
            `<p>Hi ${escapeHtml(buyer?.name ?? "")},</p>
             <p>Sorry, the seller can't send ${rejected.length === 1 ? "this book" : "these books"}:</p>
             ${bookList(rejected)}
             <p>${whole
                ? "Your order was cancelled, so you don't need to pay anything."
                : `The rest of your order is still going ahead. New total: ${money(order.totalAmount)} (cash on delivery).`}</p>
             ${link("/account/orders", "View your orders")}`
        );
    });
