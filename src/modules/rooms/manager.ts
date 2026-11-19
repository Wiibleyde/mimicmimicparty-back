import { createRoomManager } from "../../game/runtime/room-manager";
import { soundService } from "../sounds/service";

export const roomManager = createRoomManager(soundService);
