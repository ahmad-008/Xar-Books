import type { Metadata } from "next";
import AdminReviews from "@/app/components/AdminReviews";

export const metadata: Metadata = {
    title: "Reviews | Xar Books Admin",
};

export default function AdminReviewsPage() {
    return (
        <div className="mx-auto max-w-5xl px-4 py-10">
            <AdminReviews />
        </div>
    );
}
