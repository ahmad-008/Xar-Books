"use client";

import Link from "next/link";
import Image from "next/image";
import { User2 } from "lucide-react";
import { BookLoader } from "@/lib/BookLoader";
import { useGetProductsQuery, useGetSellerReviewsQuery } from "@/store/api";
import NoData from "@/app/components/NoData";
import SellerReviews from "@/app/components/SellerReviews";

export default function SellerProfile({ sellerId }: { sellerId: string }) {
    const { data: reviews, isLoading, isError } = useGetSellerReviewsQuery({ sellerId, limit: 50 });
    const { data: books } = useGetProductsQuery({ seller: sellerId, limit: 24 });

    if (isLoading) {
        return (
            <div className="flex justify-center py-16">
                <BookLoader />
            </div>
        );
    }

    if (isError || !reviews) {
        return <NoData message="Seller not found" description="This seller doesn't exist or is no longer active." />;
    }

    const seller = reviews.data;
    const bookList = books?.data ?? [];

    return (
        <div className="container mx-auto max-w-5xl space-y-8 px-4 py-8">
            <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-orange-100">
                    <User2 className="h-7 w-7 text-orange-600" />
                </div>
                <div className="min-w-0">
                    <h1 className="break-words text-2xl font-bold">{seller.sellerName}</h1>
                    {seller.memberSince && (
                        <p className="text-sm text-gray-500">Selling on Xar Books since {new Date(seller.memberSince).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>
                    )}
                </div>
            </div>

            <section className="rounded-xl border bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold">Reviews</h2>
                <SellerReviews sellerId={sellerId} limit={50} />
            </section>

            <section>
                <h2 className="mb-4 text-lg font-semibold">
                    Books for sale{books?.pagination ? ` (${books.pagination.total})` : ""}
                </h2>
                {bookList.length === 0 ? (
                    <p className="text-sm text-gray-500">No books for sale right now</p>
                ) : (
                    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                        {bookList.map((book) => (
                            <li key={book._id}>
                                <Link href={`/books/${book._id}`} className="block rounded-lg border bg-white p-3 shadow-sm hover:shadow-md">
                                    <Image
                                        src={book.images[0] || "/images/no-book.jpg"}
                                        alt={book.title}
                                        width={200}
                                        height={260}
                                        className="h-40 w-full bg-gray-100 object-contain"
                                    />
                                    <p className="mt-2 line-clamp-2 text-sm font-medium">{book.title}</p>
                                    <p className="text-sm font-bold">${book.finalPrice.toFixed(2)}</p>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
                {books?.pagination && books.pagination.total > bookList.length && (
                    <p className="mt-3 text-sm text-gray-500">Showing the {bookList.length} newest books</p>
                )}
            </section>
        </div>
    );
}
