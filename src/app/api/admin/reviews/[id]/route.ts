import { handle } from "@/server/utils/http";
import { setReviewHidden } from "@/server/controllers/admin.controller";

export const PATCH = handle(setReviewHidden);
