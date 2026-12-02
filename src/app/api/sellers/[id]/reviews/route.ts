import { handle } from "@/server/utils/http";
import { getSellerReviews } from "@/server/controllers/review.controller";

export const GET = handle(getSellerReviews);
