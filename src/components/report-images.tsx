"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { addReportImage, removeReportImage } from "@/lib/actions/report-image-actions";
import { shrinkImage } from "@/lib/shrink-image";
import type { VisitImages } from "@/lib/queries/report-images";

/**
 * Graphs and other images that print after the report. `canEnter` / `canApprove`
 * mirror the rule in report-image-actions: once a test is approved, only an
 * approver can change its images.
 */
export function ReportImages({ tests, images: initial, canEnter, canApprove, className }: VisitImages & { canEnter: boolean; canApprove: boolean; className?: string }) {
  // Kept here rather than refreshing the page, so results being typed are safe.
  const [images, setImages] = useState(initial);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const canEdit = (approved: boolean) => canApprove || (canEnter && !approved);
  const choices = tests.filter((t) => canEdit(t.approved));
  const [picked, setPicked] = useState("");
  // With several tests there is no default: a graph under the wrong test's name
  // is worse than one more click.
  const entryId = choices.length === 1 ? choices[0].entryId : picked;

  if (choices.length === 0 && images.length === 0) return null;

  function upload(files: File[]) {
    start(async () => {
      for (const file of files) {
        try {
          const fd = new FormData();
          fd.set("entryId", entryId);
          fd.set("file", await shrinkImage(file));
          const res = await addReportImage(fd);
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          setImages((list) => [...list, res.data]);
        } catch (err) {
          toast.error(err instanceof Error && err.message.startsWith('"') ? err.message : "The image could not be uploaded. Please try again.");
          return;
        }
      }
      toast.success(files.length === 1 ? "Image added" : `${files.length} images added`);
    });
  }

  function remove(id: string) {
    if (!window.confirm("Remove this image from the report?")) return;
    start(async () => {
      const res = await removeReportImage(id);
      if (res.ok) setImages((list) => list.filter((i) => i.id !== id));
      else toast.error(res.error);
    });
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Report images</CardTitle>
        <CardDescription>Graphs or photos, if this report needs them. They print on a new page after the results.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {images.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {images.map((img) => (
              <figure key={img.id} className="overflow-hidden rounded-lg border border-border">
                <a href={img.url} target="_blank" rel="noreferrer" className="flex h-36 items-center justify-center bg-surface">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt={`Image for ${img.label}`} className="max-h-full max-w-full object-contain" />
                </a>
                <figcaption className="flex items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-xs">
                  <span className="truncate font-medium">{img.label}</span>
                  {canEdit(img.approved) && (
                    <button type="button" onClick={() => remove(img.id)} disabled={pending} aria-label={`Remove image for ${img.label}`} className="rounded p-1 text-muted-foreground hover:bg-danger-50 hover:text-destructive">
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        {choices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {choices.length > 1 && (
              <Select value={entryId} onChange={(e) => setPicked(e.target.value)} aria-label="Test this image belongs to" className="w-64 max-w-full">
                <option value="">Which test is it for?</option>
                {choices.map((t) => (
                  <option key={t.entryId} value={t.entryId}>
                    {t.label}
                  </option>
                ))}
              </Select>
            )}
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) upload(files);
              }}
            />
            <Button type="button" variant="outline" loading={pending} disabled={!entryId} onClick={() => input.current?.click()}>
              <ImagePlus className="size-4" /> Add image
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
