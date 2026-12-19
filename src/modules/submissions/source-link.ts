const ALLOWED_HOSTS = ["youtube.com", "youtu.be", "soundcloud.com", "snd.sc"];
const URL_PREFIX =
  /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:javascript|data|vbscript|file):|[\w-]+(?:\.[\w-]+)+\/)/i;

export function isAcceptableSource(source: string): boolean {
  if (!URL_PREFIX.test(source)) return true;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(source) ? source : `https://${source}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  );
}
