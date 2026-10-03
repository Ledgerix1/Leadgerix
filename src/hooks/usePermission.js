import { hasPermission } from "../data/permissions";

export default function usePermission(role) {
  return (permission) => hasPermission(role, permission);
}
