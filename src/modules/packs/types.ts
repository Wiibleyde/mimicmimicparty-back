import type { ImageError } from "../../infra/image-upload";

export const PACK_ACCESS = ["FREE", "SHOP"] as const;
type PackAccess = (typeof PACK_ACCESS)[number];

export const PACK_VISIBILITY = ["PRIVATE", "FRIENDS"] as const;
type PackVisibility = (typeof PACK_VISIBILITY)[number];

export type Pack = {
  id: string;
  name: string;
  accessType: PackAccess;
  published: boolean;
  ownerId: string | null;
  visibility: PackVisibility;
  shareCode: string | null;
  soundIds: string[];
  activeSoundCount: number;
  previewSoundId: string | null;
  coverKey: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicPack = Pick<
  Pack,
  "id" | "name" | "accessType" | "activeSoundCount" | "previewSoundId" | "coverKey"
>;

export type SharedPack = Pick<Pack, "id" | "name" | "activeSoundCount" | "previewSoundId"> & {
  owner: { id: string; pseudo: string };
};

export type DrawPack = Pick<Pack, "id" | "published" | "accessType" | "ownerId" | "visibility"> & {
  activeSoundIds: string[];
};

export type NewPack = { name: string; accessType: PackAccess };
export type PackPatch = Partial<NewPack & { published: boolean; visibility: PackVisibility }>;
export type PersonalPackPatch = Pick<PackPatch, "name" | "visibility">;

export type PackError = "PACK_NOT_FOUND" | "PACK_NAME_TAKEN" | "PACK_EMPTY" | "UNKNOWN_SOUNDS";

export type PersonalPackError =
  | "PACK_NOT_FOUND"
  | "PACK_NAME_TAKEN"
  | "TOO_MANY_PACKS"
  | "UNKNOWN_SOUNDS";

export type PackResult<E extends PackError | PersonalPackError | ImageError = PackError> =
  | { ok: true; pack: Pack }
  | { ok: false; code: E };

export type ShopPack = Pick<
  Pack,
  "id" | "name" | "activeSoundCount" | "previewSoundId" | "coverKey"
> & { owned: boolean };
