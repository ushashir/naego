"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { CreateFundSchema, type CreateFundInput } from "@/lib/schemas/fund";
import { createFundAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewFundForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateFundInput>({
    resolver: zodResolver(CreateFundSchema),
    defaultValues: { currency: "NGN", style: "PooledSavings" },
  });

  async function onSubmit(data: CreateFundInput) {
    setServerError(null);
    const result = await createFundAction(data);
    if (!result.ok) {
      setServerError(result.error);
      return;
    }
    router.push(`/funds/${result.data.id}/settings`);
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" {...register("name")} />
        {errors.name && (
          <p role="alert" className="text-sm text-destructive">
            {errors.name.message}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="institution">Institution</Label>
        <Input id="institution" placeholder="e.g. Axa Mansard" {...register("institution")} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="description">Description</Label>
        <Input id="description" {...register("description")} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="currency">Currency</Label>
          <Input id="currency" maxLength={3} {...register("currency")} />
          {errors.currency && (
            <p role="alert" className="text-sm text-destructive">
              {errors.currency.message}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="startDate">Start date</Label>
          <Input id="startDate" type="date" {...register("startDate")} />
          {errors.startDate && (
            <p role="alert" className="text-sm text-destructive">
              {errors.startDate.message}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="style">Style</Label>
        <select id="style" className="h-10 rounded-md border border-input bg-background px-3 text-sm" {...register("style")}>
          <option value="PooledSavings">Pooled savings</option>
          <option value="SharedWallet">Shared wallet</option>
        </select>
      </div>

      {serverError && (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      )}

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Creating..." : "Create fund"}
      </Button>
    </form>
  );
}
