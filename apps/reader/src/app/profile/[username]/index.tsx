import { useLocalSearchParams } from "expo-router";

import { ProfileView } from "@/components/ProfileView";

// Anyone's public space
export default function UserProfile() {
  const { username } = useLocalSearchParams<{ username: string }>();
  return <ProfileView username={username} />;
}
