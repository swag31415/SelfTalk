import { route } from "@/lib/api";
import { publicSide, sidesForOwner } from "@/lib/journal-sides";

export const GET = route(async ({ owner }) => Response.json((await sidesForOwner(owner)).map(publicSide)));
