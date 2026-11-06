// The app talks to one API: the gateway (services/gateway).
// Web on this computer → localhost works. On a phone, set
// EXPO_PUBLIC_API_URL=http://<your-computer-LAN-IP>:4000 in apps/reader/.env
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";
