import { redirect } from "next/navigation";

// Keep existing bookmarks and links from the original editor working.
export default function SettingsPage() {
  redirect("/shop?view=api-connections");
}
