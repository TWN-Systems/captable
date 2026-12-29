import { createContext, useContext } from "react";
export const Identity = createContext(null);
export function useSession() {
  return { data: { user: useContext(Identity) } };
}
export function signOut() {
  location.assign("/cdn-cgi/access/logout");
}
export function usePathname() {
  return location.pathname === "/"
    ? "/company"
    : location.pathname.replace(/\/$/, "");
}
export function useRouter() {
  return {
    push: (path) => location.assign(path === "/ai" ? "/company/ai" : path),
  };
}
export function pushModal() {
  window.dispatchEvent(new Event("captable:unavailable"));
}
