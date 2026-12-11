// Shared by the server root layout and the client theme picker. Kept out of
// any "use client" file so the server receives the real string values.
export const THEME_STORAGE_KEY = "zenflo-theme";
// Light / dark mode, stored separately from the accent colour.
export const MODE_STORAGE_KEY = "zenflo-mode";

// Runs in <head> before the first paint so a saved theme never flashes teal
// and dark mode never flashes white. With no saved mode, follow the system.
export const THEME_BOOT_SCRIPT = `try{var d=document.documentElement,t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t)d.dataset.theme=t;var m=localStorage.getItem("${MODE_STORAGE_KEY}");if(m!=="light"&&m!=="dark")m=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.dataset.mode=m}catch(e){}`;
