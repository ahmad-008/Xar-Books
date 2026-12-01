"use client";

import { Suspense, useEffect } from "react";
import { useDispatch } from "react-redux";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import toast from "react-hot-toast";
import { useGetMeQuery } from "@/store/api";
import { authStatus, setUser } from "@/store/slice/userSlice";

const ERRORS: Record<string, string> = {
    cancelled: "Google sign-in was cancelled",
    blocked: "Your account has been blocked",
    expired: "Google sign-in took too long. Please try again",
};

function GoogleLoginResult() {
    const error = useSearchParams().get("error");
    const dispatch = useDispatch();
    const router = useRouter();
    const { data, isError } = useGetMeQuery(undefined, { skip: !!error });

    useEffect(() => {
        if (error || isError) {
            toast.error(ERRORS[error ?? ""] ?? "Google sign-in failed. Please try again");
            router.replace("/");
        } else if (data) {
            dispatch(setUser(data.data));
            dispatch(authStatus());
            const isAdmin = data.data.role === "admin";
            toast.success(isAdmin ? "Logged in as admin" : "Logged in successfully");
            router.replace(isAdmin ? "/admin" : "/");
        }
    }, [error, isError, data, dispatch, router]);

    return null;
}

export default function GoogleLoginPage() {
    return (
        <div className="flex min-h-[50vh] items-center justify-center">
            <LoaderCircle className="h-8 w-8 animate-spin text-gray-500" />
            <Suspense>
                <GoogleLoginResult />
            </Suspense>
        </div>
    );
}
