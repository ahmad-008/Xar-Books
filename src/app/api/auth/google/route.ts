import { handle } from "@/server/utils/http";
import { startGoogleLogin } from "@/server/controllers/googleAuth.controller";

export const GET = handle(startGoogleLogin);
