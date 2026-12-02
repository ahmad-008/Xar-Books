"use client";

import Link from "next/link";
import Image from "next/image";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import { CreditCard, LoaderCircle, PackageCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BookLoader } from "@/lib/BookLoader";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { STATUS_STYLES } from "@/lib/orderStatus";
import { MyReview, Order, useCancelOrderMutation, useConfirmReceivedMutation, useGetMyOrdersQuery, useGetMyReviewsQuery, usePayOrderMutation } from "@/store/api";
import { RootState } from "@/store/store";
import NoData from "./NoData";
import LoginRequired from "./LoginRequired";
import RateSeller from "./RateSeller";

const canCancel = (order: Order) =>
    order.orderStatus === "processing" &&
    order.items.every((item) => item.status === "processing" || item.status === "cancelled");

const canPay = (order: Order) =>
    order.paymentMethod === "Card" && order.paymentStatus === "pending" && order.orderStatus === "processing";

const deliveredSellers = (order: Order) => {
    const sellers = new Map<string, string[]>();
    for (const item of order.items) {
        if (item.status === "delivered") sellers.set(item.seller, [...(sellers.get(item.seller) ?? []), item.title]);
    }
    return [...sellers];
};

const ratingFor = (reviews: MyReview[], orderId: string, sellerId: string) =>
    reviews.find((review) => review.order === orderId && review.seller === sellerId)?.rating;

const paymentLabel = (order: Order) => {
    if (order.paymentStatus === "refunded") return "refunded";
    if (order.orderStatus === "cancelled") return "not charged";
    return order.paymentStatus;
};

export default function MyOrdersContent() {
    const user = useSelector((state: RootState) => state.user.user);
    const { data, isLoading, isError } = useGetMyOrdersQuery(undefined, { skip: !user, refetchOnMountOrArgChange: true, });
    const [cancelOrder, { isLoading: isCancelling, originalArgs: cancellingId }] = useCancelOrderMutation();
    const [payOrder, { isLoading: isPaying, originalArgs: payingId }] = usePayOrderMutation();
    const { data: myReviews } = useGetMyReviewsQuery(undefined, { skip: !user });
    const [confirmReceived,  {isLoading: isConfirming, originalArgs: confirmingId}] = useConfirmReceivedMutation();

    if (!user) {
        return (
            <LoginRequired title="My orders" message="Log in to see your orders." />
        );
    }

    if (isLoading) {
        return (
            <div className="flex justify-center py-16">
                <BookLoader />
            </div>
        );
    }

    if (isError) {
        return <NoData message="Couldn't load your orders" description="Please check your connection and try again." />;
    }

    const orders = data?.data ?? [];

    if (orders.length === 0) {
        return (
            <div className="space-y-4 text-center">
                <NoData message="No orders yet" description="Books you order will show here." />
                <Button asChild className="rounded-md normal-case tracking-normal">
                    <Link href="/books">Browse books</Link>
                </Button>
            </div>
        );
    }

    const handleCancel = async (order: Order) => {
        const note = order.paymentStatus === "paid" ? " You'll get a full refund to your card." : "";
        if (!window.confirm(`Cancel this order?${note}`)) return;
        try {
            const result = await cancelOrder(order._id).unwrap();
            toast.success(result.message ?? "Order cancelled");
        } catch (error) {
            toast.error(getErrorMessage(error));
        }
    };

    const handleReceived = async(id: string) => {
        if(!window.confirm("Have all the books in this order arrived?")) return;
        try {
            const result = await confirmReceived(id).unwrap();
            toast.success(result.message ?? "Order marked as received");
        } catch (error) {
            toast.error(getErrorMessage(error));
        }
    }

    const handlePay = async (id: string) => {
        try {
            const result = await payOrder(id).unwrap();
            window.location.assign(result.checkoutUrl);
        } catch (error) {
            toast.error(getErrorMessage(error));
        }
    };

    return (
        <div className="space-y-6">
            <h1 className="text-2xl font-bold">My orders</h1>
            <ul className="space-y-4">
                {orders.map((order) => (
                    <li key={order._id} className="space-y-3 rounded-lg border bg-white p-4 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="text-muted-foreground">
                                {new Date(order.createdAt).toLocaleDateString()} · #{order._id.slice(-6).toUpperCase()}
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[order.orderStatus]}`}>
                                {order.orderStatus}
                            </span>
                        </div>

                        <ul className="space-y-2">
                            {order.items.map((item) => (
                                <li key={item.product} className="flex items-center gap-3">
                                    <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded bg-gray-50">
                                        <Image src={item.image || "/images/no-book.jpg"} alt={item.title} fill sizes="40px" className="object-cover" />
                                    </div>
                                    <span className="line-clamp-1 min-w-0 flex-1 text-sm">{item.title}</span>
                                    {order.orderStatus !== "cancelled" && (
                                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[item.status]}`}>
                                            {item.status}
                                        </span>
                                    )}
                                    <span className="text-sm">${item.price.toFixed(2)}</span>
                                </li>
                            ))}
                        </ul>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                            <Badge variant="secondary">
                                {order.paymentMethod === "COD" ? "Cash on delivery" : "Card"} · {paymentLabel(order)}
                            </Badge>
                            <div className="flex items-center gap-3">
                                {canPay(order) && (
                                    <Button
                                        size="sm"
                                        onClick={() => handlePay(order._id)}
                                        disabled={isPaying}
                                        className="normal-case tracking-normal"
                                    >
                                        {isPaying && payingId === order._id ? (
                                            <LoaderCircle className="mr-1 h-4 w-4 animate-spin" />
                                        ) : (
                                            <CreditCard className="mr-1 h-4 w-4" />
                                        )

                                        }
                                        Pay now
                                    </Button>
                                )

                                }

                                {order.orderStatus === "shipped" && (
                                    <Button
                                        size="sm"
                                        onClick={() => handleReceived(order._id)}
                                        disabled={isConfirming}
                                        className="normal-case tracking-normal"

                                    >
                                        {isConfirming && confirmingId === order._id ? (
                                            <LoaderCircle className="mr-1 h-4 w-4 animate-spin" />
                                        ) : (
                                            <PackageCheck className="mr-1 h-4 w-4" />
                                        )

                                        }
                                        Confirm received

                                    </Button>
                                )

                                }

                                {canCancel(order) && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleCancel(order)}
                                        disabled={isCancelling}
                                        className="normal-case tracking-normal text-red-600 hover:text-red-700"
                                    >
                                        {isCancelling && cancellingId === order._id ? (
                                            <LoaderCircle className="mr-1 h-4 w-4 animate-spin" />
                                        ) : (
                                            <XCircle className="mr-1 h-4 w-4" />
                                        )}
                                        Cancel order
                                    </Button>
                                )}
                                <span className="font-bold">Total ${order.totalAmount.toFixed(2)}</span>
                            </div>
                        </div>

                        {deliveredSellers(order).length > 0 && (
                            <div className="space-y-2 border-t pt-3">
                                {deliveredSellers(order).map(([sellerId, books]) => (
                                    <RateSeller
                                        key={sellerId}
                                        orderId={order._id}
                                        sellerId={sellerId}
                                        books={books}
                                        myRating={ratingFor(myReviews?.data ?? [], order._id, sellerId)}
                                    />
                                ))}
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}
