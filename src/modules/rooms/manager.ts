import { createRoomManager } from "../../game/runtime/room-manager";
import { soundPool } from "../packs/sound-pool";
import { soundService } from "../sounds/service";

export const roomManager = createRoomManager({
  soundPool: (packIds, hostUserId) => soundPool.resolve(packIds, hostUserId),
  referenceFeatures: (ids) => soundService.referenceFeatures(ids),
  soundNames: (ids) => soundService.soundNames(ids),
});
