import { handle } from "@/server/utils/http";
import { getMyReviews } from "@/server/controllers/review.controller";

export const GET = handle(getMyReviews);
