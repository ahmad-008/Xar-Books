"use client";

import { useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BookLoader } from "@/lib/BookLoader";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { AdminReview, useGetAdminReviewsQuery, useSetReviewHiddenMutation } from "@/store/api";
import NoData from "./NoData";
import Pagination from "./Pagination";
import Stars from "./Stars";

export default function AdminReviews() {
    const [page, setPage] = useState(1);
    const [hiddenOnly, setHiddenOnly] = useState(false);
    const { data, isLoading, isError } = useGetAdminReviewsQuery({ page, hiddenOnly }, { refetchOnMountOrArgChange: true });
    const [setReviewHidden, { isLoading: isSaving }] = useSetReviewHiddenMutation();

    const reviews = data?.data ?? [];

    const toggle = async (review: AdminReview) => {
        const hidden = !review.hidden;
        if (hidden && !window.confirm("Hide this review from the website?")) return;
        try {
            const result = await setReviewHidden({ id: review._id, hidden }).unwrap();
            toast.success(result.message ?? "Saved");
        } catch (error) {
            toast.error(getErrorMessage(error));
        }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold">Reviews</h1>
                    <p className="text-sm text-muted-foreground">{data?.pagination.total ?? 0} found</p>
                </div>
                <div className="flex gap-2">
                    <Button size="sm" variant={hiddenOnly ? "outline" : "default"} onClick={() => { setHiddenOnly(false); setPage(1); }} className="normal-case tracking-normal">
                        All
                    </Button>
                    <Button size="sm" variant={hiddenOnly ? "default" : "outline"} onClick={() => { setHiddenOnly(true); setPage(1); }} className="normal-case tracking-normal">
                        Hidden
                    </Button>
                </div>
            </div>

            {isLoading ? (
                <div className="flex justify-center py-16">
                    <BookLoader />
                </div>
            ) : isError ? (
                <NoData message="Couldn't load the reviews" description="Please check your connection and try again." />
            ) : reviews.length === 0 ? (
                <NoData message="No reviews found" description={hiddenOnly ? "No reviews are hidden." : "Buyers haven't left any reviews yet."} />
            ) : (
                <ul className="space-y-3">
                    {reviews.map((review) => (
                        <li key={review._id} className={`rounded-lg border bg-white p-4 shadow-sm ${review.hidden ? "opacity-60" : ""}`}>
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1 space-y-1 text-sm">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Stars rating={review.rating} />
                                        {review.hidden && <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium">Hidden</span>}
                                        <span className="text-xs text-gray-400">{new Date(review.createdAt).toLocaleDateString()}</span>
                                    </div>
                                    <p className="break-words text-gray-700">{review.comment || <span className="italic text-gray-400">No comment</span>}</p>
                                    <p className="break-words text-xs text-muted-foreground">
                                        By {review.buyer ? `${review.buyer.name} (${review.buyer.email})` : "Deleted user"} · Seller{" "}
                                        {review.seller ? <Link href={`/sellers/${review.seller._id}`} className="underline">{review.seller.name}</Link> : "Deleted seller"} ·{" "}
                                        <Link href={`/admin/orders/${review.order}`} className="underline">Order #{review.order.slice(-6).toUpperCase()}</Link>
                                    </p>
                                </div>
                                <Button size="sm" variant="outline" disabled={isSaving} onClick={() => toggle(review)} className="normal-case tracking-normal">
                                    {review.hidden ? <Eye className="mr-1 h-4 w-4" /> : <EyeOff className="mr-1 h-4 w-4" />}
                                    {review.hidden ? "Show" : "Hide"}
                                </Button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}

            <Pagination currentPage={page} totalPages={data?.pagination.pages ?? 0} onPageChange={setPage} />
        </div>
    );
}
