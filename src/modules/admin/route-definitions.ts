import { errorContent } from "../../http/openapi";

export const adminSecurity: Record<string, string[]>[] = [
  { sessionCookie: [] },
  { adminApiKey: [] },
];

export const adminAuthResponses = {
  401: {
    description:
      "`UNAUTHENTICATED` : pas de session ; `UNAUTHORIZED` : clé admin envoyée mais fausse",
    content: errorContent,
  },
  403: { description: "`FORBIDDEN` : le rôle du compte ne le permet pas", content: errorContent },
} as const;
