// The welcome (slide-to-start) screen shows once per app launch, and only when the app starts on Home.
// Module state lives as long as the app process (or the browser page), so a restart shows it again.
let done = false;

export const welcomeDone = () => done;

export function markWelcomeDone() {
  done = true;
}

// Called once with the first screen the app opens on: anything but Home means the user
// is already inside the app, so tapping Home later goes straight to the shelves.
export function noteLaunchPath(path: string) {
  if (path !== "/") done = true;
}
