import { requestApi } from "./api";

export async function getMyProfile() {
  const result = await requestApi("/me");
  return result.user;
}

export async function updateMyProfile(changes) {
  const result = await requestApi("/me", { method: "PATCH", body: changes });
  return result.user;
}

export async function uploadMyProfilePicture(file) {
  const result = await requestApi("/me/profile-picture", { method: "POST", body: file });
  return result.profilePictureUrl;
}

export async function removeMyProfilePicture() {
  const result = await requestApi("/me/profile-picture", { method: "DELETE" });
  return result.profilePictureUrl;
}
