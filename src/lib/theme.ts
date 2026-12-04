// Shared by the server root layout and the client theme picker. Kept out of
// any "use client" file so the server receives the real string values.
export const THEME_STORAGE_KEY = "zenflo-theme";

// Runs in <head> before the first paint so a saved theme never flashes teal.
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t)document.documentElement.dataset.theme=t}catch(e){}`;
