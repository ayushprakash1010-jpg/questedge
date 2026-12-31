import { redirect } from "next/navigation";

/**
 * Hidden: a shadow session only saved a record that it had started. It never showed the customer's
 * account. The API behind it is still there for when that is built.
 */
export default function ShadowModePage() {
  redirect("/tools");
}
