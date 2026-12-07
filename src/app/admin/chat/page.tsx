import type { Metadata } from "next";
import AdminChat from "@/app/components/AdminChat";

export const metadata: Metadata = {
    title: "Assistant | Xar Books Admin",
};

export default function AdminChatPage() {
    return (
        <div className="mx-auto max-w-4xl px-4 py-6">
            <AdminChat />
        </div>
    );
}
