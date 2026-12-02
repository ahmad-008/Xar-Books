import { handle } from "@/server/utils/http";
import { createReview } from "@/server/controllers/review.controller";

export const POST = handle(createReview);
