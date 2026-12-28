import { sentenceCase } from "@/lib/format/sentence-case";
import { VenueOptions } from "@/components/VenueOptions";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";
import { getVenues } from "@/lib/venues/venue";
import { Badge, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { createUser, updateUser, deleteUser, deactivateUser, reactivateUser } from "./actions";

const ROLES = ["STAFF", "MANAGER", "ADMIN"] as const;
const ROLE_COLOR: Record<string, "gray" | "blue" | "green"> = {
  STAFF: "gray",
  MANAGER: "blue",
  ADMIN: "green",
};

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ notice?: string; error?: string }> }) {
  const me = await requireRole("ADMIN");
  const { notice, error } = await searchParams;
  const [users, venues] = await Promise.all([
    prisma.user.findMany({ include: { homeVenue: true }, orderBy: { name: "asc" } }),
    getVenues(),
  ]);

  return (
    <div>
      <PageHeader title="Users" subtitle="Team members and their access levels." />
      {notice && <p role="status" className="mb-4 rounded-md border border-good-200 bg-good-50 px-4 py-2 text-sm text-good-800">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-md border border-watch-300 bg-watch-50 px-4 py-2 text-sm text-watch-900">{error}</p>}

      <details className="mb-5">
        <summary className="cursor-pointer text-sm font-medium text-action">Add user</summary>
        <Card className="mt-2 p-4">
          <form action={createUser} className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Field label="Name">
                <Input name="name" required placeholder="Jamie Cook" />
              </Field>
              <Field label="Email">
                <Input name="email" type="email" required placeholder="jamie@restaurant.com" />
              </Field>
              <Field label="Temp password">
                <Input name="password" type="text" required placeholder="min 6 chars" />
              </Field>
              <Field label="Role">
                <Select name="role" defaultValue="STAFF">
                  {ROLES.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Home venue">
                <Select name="homeVenueId" defaultValue="">
                  <option value="">— none —</option>
                  <VenueOptions venues={venues} />
                </Select>
              </Field>
            </div>
            <Button type="submit">Add user</Button>
          </form>
        </Card>
      </details>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50 text-left text-sm font-normal text-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Name</th>
              <th className="px-4 py-2.5 font-medium">Email</th>
              <th className="px-4 py-2.5 font-medium">Role</th>
              <th className="px-4 py-2.5 font-medium">Home venue</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {users.map((u) => (
              <tr key={u.id} className={`align-top ${u.deactivatedAt ? "bg-zinc-50 text-zinc-500" : ""}`}>
                <td className="px-4 py-2.5 font-medium text-zinc-800">
                  {u.name}
                  {u.id === me.id && <span className="ml-1 text-xs text-zinc-500">(you)</span>}
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-action">Edit</summary>
                    <form action={updateUser} className="mt-2 space-y-2 rounded-lg bg-zinc-50 p-3">
                      <input type="hidden" name="id" value={u.id} />
                      <Field label="Name">
                        <Input name="name" defaultValue={u.name} />
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Role">
                          <Select name="role" defaultValue={u.role}>
                            {ROLES.map((r) => (
                              <option key={r}>{r}</option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Home venue">
                          <Select name="homeVenueId" defaultValue={u.homeVenueId ?? ""}>
                            <option value="">— none —</option>
                            <VenueOptions venues={venues} current={u.homeVenue} />
                          </Select>
                        </Field>
                      </div>
                      <Field label="Reset password" hint="Leave blank to keep current">
                        <Input name="password" type="text" placeholder="new password" />
                      </Field>
                      <Button type="submit" variant="secondary">Save</Button>
                    </form>
                  </details>
                </td>
                <td className="px-4 py-2.5 text-zinc-600">{u.email}</td>
                <td className="px-4 py-2.5">
                  <Badge color={ROLE_COLOR[u.role]}>{sentenceCase(u.role)}</Badge>
                </td>
                <td className="px-4 py-2.5 text-zinc-600">{u.homeVenue?.name ?? "—"}</td>
                <td className="px-4 py-2.5">{u.deactivatedAt ? <Badge color="gray">Deactivated</Badge> : <span className="text-xs text-zinc-500">Active</span>}</td>
                <td className="px-4 py-2.5 text-right">
                  {u.id !== me.id && (
                    <div className="flex flex-col items-end gap-2">
                      {u.deactivatedAt ? (
                        <form action={reactivateUser}>
                          <input type="hidden" name="id" value={u.id} />
                          <ConfirmSubmitButton message={`Let ${u.name} sign in again?`} className="text-xs text-action hover:underline">Reactivate</ConfirmSubmitButton>
                        </form>
                      ) : (
                        <form action={deactivateUser}>
                          <input type="hidden" name="id" value={u.id} />
                          <ConfirmSubmitButton message={`Deactivate ${u.name}? They are signed out right away and can't sign in. Their prep, production and audit history is kept.`} className="text-xs font-medium text-watch-700 hover:underline">Deactivate</ConfirmSubmitButton>
                        </form>
                      )}
                      <form action={deleteUser}>
                        <input type="hidden" name="id" value={u.id} />
                        <ConfirmSubmitButton message={`Permanently delete ${u.name}? This only works for accounts with no recorded work; otherwise deactivate them.`} className="text-xs text-safety-500 hover:underline">Delete</ConfirmSubmitButton>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
