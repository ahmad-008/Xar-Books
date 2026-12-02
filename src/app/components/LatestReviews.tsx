"use client";

import Link from "next/link";
import { Quote } from "lucide-react";
import { useGetLatestReviewsQuery } from "@/store/api";
import Stars from "./Stars";

export default function LatestReviews() {
    const { data } = useGetLatestReviewsQuery();
    const reviews = data?.data ?? [];

    if (reviews.length === 0) return null;

    return (
        <section className="bg-white py-16">
            <div className="container mx-auto px-4">
                <h2 className="mb-12 text-center text-3xl font-bold">
                    What buyers say about our <span className="text-primary">sellers</span>
                </h2>
                <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {reviews.map((review) => (
                        <li key={review._id} className="flex flex-col rounded-xl border bg-gray-50 p-6 shadow-sm">
                            <Quote className="mb-3 h-6 w-6 text-primary/40" />
                            <p className="grow break-words text-gray-700">{review.comment}</p>
                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm">
                                <div>
                                    <Stars rating={review.rating} />
                                    <p className="mt-1 font-medium">{review.buyerName}</p>
                                </div>
                                <Link href={`/sellers/${review.sellerId}`} className="text-primary hover:underline">
                                    Seller: {review.sellerName}
                                </Link>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
