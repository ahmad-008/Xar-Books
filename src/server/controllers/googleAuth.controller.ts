import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { User } from "../models/User";
import { setAuthCookie } from "../utils/auth";
import { appUrl } from "../utils/http";

const STATE_COOKIE = "google_state";
const stateCookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/api/auth/google",
};

const googleConfig = (req: NextRequest) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        throw new Error("GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing from .env.local");
    }
    return { clientId, clientSecret, redirectUri: `${appUrl(req)}/api/auth/google/callback` };
};

export const startGoogleLogin = async (req: NextRequest) => {
    const { clientId, redirectUri } = googleConfig(req);
    const state = crypto.randomBytes(32).toString("hex");

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
        prompt: "select_account",
    }).toString();

    const res = NextResponse.redirect(url);
    res.cookies.set(STATE_COOKIE, state, { ...stateCookieOptions, maxAge: 10 * 60 });
    return res;
};

type GoogleProfile = { aud: string; iss: string; exp: number; email?: string; email_verified?: boolean; name?: string };

const fetchGoogleProfile = async (req: NextRequest, code: string) => {
    const { clientId, clientSecret, redirectUri } = googleConfig(req);
    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    });
    if (!response.ok) return null;

    const { id_token } = await response.json();
    if (typeof id_token !== "string") return null;

    const profile: GoogleProfile = JSON.parse(Buffer.from(id_token.split(".")[1], "base64url").toString());
    const validIssuer = profile.iss === "https://accounts.google.com" || profile.iss === "accounts.google.com";
    if (profile.aud !== clientId || !validIssuer || profile.exp * 1000 < Date.now()) return null;
    if (!profile.email || profile.email_verified !== true) return null;
    return profile;
};

const nameFrom = (profile: GoogleProfile) => {
    const name = (profile.name ?? "").trim().slice(0, 50);
    return name.length >= 2 ? name : profile.email!.split("@")[0].slice(0, 50).padEnd(2, "_");
};

const randomPassword = () => crypto.randomBytes(32).toString("hex");

export const googleCallback = async (req: NextRequest) => {
    const params = req.nextUrl.searchParams;
    const done = (error?: string) => {
        const res = NextResponse.redirect(`${appUrl(req)}/google-login${error ? `?error=${error}` : ""}`);
        res.cookies.set(STATE_COOKIE, "", { ...stateCookieOptions, maxAge: 0 });
        return res;
    };

    const state = params.get("state");
    const savedState = req.cookies.get(STATE_COOKIE)?.value;
    if (!state || !savedState || state !== savedState) return done("expired");

    const code = params.get("code");
    if (!code) return done("cancelled");

    const profile = await fetchGoogleProfile(req, code);
    if (!profile) return done("failed");
    const email = profile.email!.toLowerCase();

    let user = await User.findOne({ email }).select("+tokenVersion");
    if (user?.isBlocked) return done("blocked");

    if (!user) {
        user = await User.create({ name: nameFrom(profile), email, password: randomPassword(), agreeTerms: true, isEmailVerified: true });
    } else if (!user.isEmailVerified) {
        user.isEmailVerified = true;
        user.password = randomPassword();
        user.tokenVersion += 1;
        await user.save();
    }

    const res = done();
    setAuthCookie(res, user._id.toString(), user.tokenVersion ?? 0);
    return res;
};
