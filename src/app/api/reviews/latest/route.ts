import { handle } from "@/server/utils/http";
import { getLatestReviews } from "@/server/controllers/review.controller";

export const GET = handle(getLatestReviews);
