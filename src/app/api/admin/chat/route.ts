import { handle } from "@/server/utils/http";
import { adminChat } from "@/server/controllers/adminChat.controller";

export const POST = handle(adminChat);
