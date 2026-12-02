import { handle } from "@/server/utils/http";
import { getAdminReviews } from "@/server/controllers/admin.controller";

export const GET = handle(getAdminReviews);
