import type { ImageError } from "../../infra/image-upload";

export const PACK_ACCESS = ["FREE", "SHOP"] as const;
type PackAccess = (typeof PACK_ACCESS)[number];

export type Pack = {
  id: string;
  name: string;
  accessType: PackAccess;
  published: boolean;
  soundIds: string[];
  activeSoundCount: number;
  previewSoundId: string | null;
  coverKey: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DrawPack = Pick<Pack, "id" | "published" | "accessType"> & {
  activeSoundIds: string[];
};

export type NewPack = { name: string; accessType: PackAccess };
export type PackPatch = Partial<NewPack & { published: boolean }>;

export type PackError = "PACK_NOT_FOUND" | "PACK_NAME_TAKEN" | "PACK_EMPTY" | "UNKNOWN_SOUNDS";

export type PackResult<E extends PackError | ImageError = PackError> =
  | { ok: true; pack: Pack }
  | { ok: false; code: E };
