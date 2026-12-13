"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { CreateFundSchema, type CreateFundInput, type FundSettings } from "@/lib/schemas/fund";
import { updateFundAction, archiveFundAction } from "../../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Fund = {
  id: string;
  name: string;
  institution: string | null;
  description: string | null;
  currency: string;
  style: "PooledSavings" | "SharedWallet";
  startDate: string | Date;
  status: "Active" | "Archived";
  settings: FundSettings;
  version: number;
};

const SETTINGS_FIELDS = [
  ["allowEarmarks", "Allow earmarks"],
  ["allowObligations", "Allow obligations"],
  ["attributeInterest", "Attribute interest to contributors by share"],
  ["allowOverdraft", "Allow withdrawals below zero"],
] as const;

function toDateInputValue(value: string | Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

export function EditFundForm({ fund }: { fund: Fund }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [settings, setSettings] = useState<FundSettings>(fund.settings);
  const [categoriesText, setCategoriesText] = useState(fund.settings.categories.join(", "));
  const [archiving, setArchiving] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateFundInput>({
    resolver: zodResolver(CreateFundSchema),
    defaultValues: {
      name: fund.name,
      institution: fund.institution ?? undefined,
      description: fund.description ?? undefined,
      currency: fund.currency,
      style: fund.style,
      startDate: toDateInputValue(fund.startDate),
    },
  });

  async function onSubmit(data: CreateFundInput) {
    setServerError(null);
    const categories = categoriesText
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    const result = await updateFundAction(fund.id, fund.version, { ...data, settings: { ...settings, categories } });
    if (!result.ok) {
      setServerError(result.error);
      return;
    }
    router.refresh();
  }

  async function onArchive() {
    if (!confirm(`Archive "${fund.name}"? It becomes read-only and is hidden from lists by default.`)) return;
    setArchiving(true);
    const result = await archiveFundAction(fund.id, fund.version);
    setArchiving(false);
    if (!result.ok) {
      setServerError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" {...register("name")} disabled={fund.status === "Archived"} />
        {errors.name && (
          <p role="alert" className="text-sm text-destructive">
            {errors.name.message}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="institution">Institution</Label>
        <Input id="institution" {...register("institution")} disabled={fund.status === "Archived"} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="description">Description</Label>
        <Input id="description" {...register("description")} disabled={fund.status === "Archived"} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="currency">Currency</Label>
          <Input id="currency" maxLength={3} {...register("currency")} disabled={fund.status === "Archived"} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="startDate">Start date</Label>
          <Input id="startDate" type="date" {...register("startDate")} disabled={fund.status === "Archived"} />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={fund.status === "Archived"}>
        <legend className="text-sm font-medium">Settings</legend>
        {SETTINGS_FIELDS.map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings[key]}
              onChange={(e) => setSettings((s) => ({ ...s, [key]: e.target.checked }))}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="categories">Expense categories (comma-separated)</Label>
        <Input
          id="categories"
          value={categoriesText}
          onChange={(e) => setCategoriesText(e.target.value)}
          disabled={fund.status === "Archived"}
        />
      </div>

      {serverError && (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      )}

      <div className="flex items-center justify-between">
        <Button type="submit" disabled={isSubmitting || fund.status === "Archived"}>
          {isSubmitting ? "Saving..." : "Save changes"}
        </Button>
        {fund.status === "Active" && (
          <Button type="button" variant="destructive" onClick={onArchive} disabled={archiving}>
            {archiving ? "Archiving..." : "Archive fund"}
          </Button>
        )}
      </div>
    </form>
  );
}
