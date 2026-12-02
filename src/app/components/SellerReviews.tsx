"use client";

import Link from "next/link";
import { useGetSellerReviewsQuery } from "@/store/api";
import Stars from "./Stars";

interface SellerReviewsProps {
    sellerId: string;
    limit?: number;
    showAllLink?: boolean;
}

export default function SellerReviews({ sellerId, limit = 3, showAllLink = false }: SellerReviewsProps) {
    const { data } = useGetSellerReviewsQuery({ sellerId, limit }, { skip: !sellerId });
    const reviews = data?.data;

    if (!reviews || reviews.count === 0) {
        return <p className="mt-3 text-sm text-gray-500">No reviews yet</p>;
    }

    return (
        <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <Stars rating={reviews.average} />
                <span className="font-medium">{reviews.average.toFixed(1)}</span>
                <span className="text-gray-500">({reviews.count} {reviews.count === 1 ? "review" : "reviews"})</span>
            </div>
            <ul className="space-y-3">
                {reviews.reviews.map((review) => (
                    <li key={review._id} className="border-t pt-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                            <Stars rating={review.rating} size="h-3 w-3" />
                            <span className="font-medium">{review.buyerName}</span>
                            <span className="text-xs text-gray-400">{new Date(review.createdAt).toLocaleDateString()}</span>
                        </div>
                        {review.comment && <p className="mt-1 break-words text-gray-600">{review.comment}</p>}
                    </li>
                ))}
            </ul>
            {showAllLink && reviews.count > reviews.reviews.length && (
                <Link href={`/sellers/${sellerId}`} className="text-sm text-primary hover:underline">
                    See all {reviews.count} reviews
                </Link>
            )}
        </div>
    );
}
