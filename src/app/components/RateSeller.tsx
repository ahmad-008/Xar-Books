"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { LoaderCircle, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/getErrorMessage";
import { useCreateReviewMutation } from "@/store/api";
import Stars from "./Stars";

interface RateSellerProps {
    orderId: string;
    sellerId: string;
    books: string[];
    myRating?: number;
}

export default function RateSeller({ orderId, sellerId, books, myRating }: RateSellerProps) {
    const [open, setOpen] = useState(false);
    const [rating, setRating] = useState(0);
    const [comment, setComment] = useState("");
    const [createReview, { isLoading }] = useCreateReviewMutation();

    if (myRating) {
        return (
            <p className="flex items-center gap-2 text-sm text-gray-600">
                You rated the seller of {books.join(", ")}: <Stars rating={myRating} />
            </p>
        );
    }

    if (!open) {
        return (
            <Button variant="outline" size="sm" onClick={() => setOpen(true)} className="normal-case tracking-normal">
                <Star className="mr-1 h-4 w-4" />
                Rate the seller of {books.length === 1 ? books[0] : `${books.length} books`}
            </Button>
        );
    }

    const submit = async () => {
        try {
            const result = await createReview({ orderId, sellerId, rating, comment }).unwrap();
            toast.success(result.message);
        } catch (error) {
            toast.error(getErrorMessage(error));
        }
    };

    return (
        <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">How was the seller of {books.join(", ")}?</p>
            <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} stars`}>
                        <Star className={`h-6 w-6 ${n <= rating ? "fill-yellow-400 text-yellow-400" : "text-gray-300"}`} />
                    </button>
                ))}
            </div>
            <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={500}
                rows={2}
                placeholder="Tell other buyers about the book's condition and delivery (optional)"
                className="w-full rounded-md border p-2 text-sm"
            />
            <div className="flex gap-2">
                <Button size="sm" onClick={submit} disabled={rating === 0 || isLoading} className="normal-case tracking-normal">
                    {isLoading && <LoaderCircle className="mr-1 h-4 w-4 animate-spin" />}
                    Submit review
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpen(false)} className="normal-case tracking-normal">
                    Cancel
                </Button>
            </div>
        </div>
    );
}
