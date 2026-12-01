import { handle } from "@/server/utils/http";
import { googleCallback } from "@/server/controllers/googleAuth.controller";

export const GET = handle(googleCallback);
