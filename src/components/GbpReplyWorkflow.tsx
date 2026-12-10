"use client";

import { useState, useTransition } from "react";
import { publishGbpReplyAction, saveGbpReplyDraftAction } from "@/app/actions";
import { CheckCircle2, Send, Sparkles } from "lucide-react";

export function GbpReplyWorkflow({
  reviewSnapshotId,
  clientName,
  rating,
  comment,
  existingReply,
  initialDraft,
  canManageGbp,
  canPublishReplies,
}: {
  reviewSnapshotId: string;
  clientName: string;
  rating: number;
  comment: string | null;
  existingReply: string | null;
  initialDraft: string | null;
  canManageGbp: boolean;
  canPublishReplies: boolean;
}) {
  const [text, setText] = useState(initialDraft ?? "");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (existingReply) {
    return (
      <div className="text-[11px] text-teal-800 bg-teal-50/70 rounded px-2.5 py-1.5">
        <strong>Published Reply:</strong> {existingReply}
      </div>
    );
  }

  function generateBrandDraft() {
    const suggested =
      rating <= 3
        ? `Thank you for sharing your feedback with ${clientName}. We take service experience seriously and have shared your note with our location manager to resolve this promptly.`
        : `Thank you for your ${rating}-star review and for choosing ${clientName}! We look forward to welcoming you again soon.`;
    setText(suggested);
    setFeedback("Suggested brand-tone draft generated (not published).");
  }

  return (
    <div className="mt-2 pt-2 border-t border-slate-200/70 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-amber-800">
          Unanswered Review — Explicit confirmation required before publishing
        </span>
        {canManageGbp && (
          <button
            type="button"
            onClick={generateBrandDraft}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
          >
            <Sparkles className="h-3 w-3" /> Suggest Brand-Tone Draft
          </button>
        )}
      </div>

      {canManageGbp && (
        <>
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`Write or edit a reply for ${comment ? "this review" : "this rating"}...`}
            className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isPending || !text.trim()}
                onClick={() =>
                  startTransition(async () => {
                    await saveGbpReplyDraftAction(reviewSnapshotId, text);
                    setFeedback("Draft saved for review.");
                  })
                }
                className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-[11px] font-medium cursor-pointer"
              >
                Save Draft
              </button>

              {canPublishReplies ? (
                !confirmOpen ? (
                  <button
                    type="button"
                    disabled={isPending || !text.trim()}
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-600 text-white hover:bg-teal-700 text-[11px] font-medium cursor-pointer"
                  >
                    <Send className="h-3 w-3" /> Publish via GBP API
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-300 rounded px-2 py-1 text-[11px]">
                    <span className="text-amber-900 font-medium">Confirm live publish?</span>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        startTransition(async () => {
                          await publishGbpReplyAction(reviewSnapshotId, text);
                          setConfirmOpen(false);
                          setFeedback("Reply published & audited.");
                        })
                      }
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-teal-700 text-white font-semibold cursor-pointer"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Yes, Publish
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(false)}
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )
              ) : (
                <span className="text-[11px] text-slate-400">
                  Your role can draft replies; Owner/Admin approval required to publish.
                </span>
              )}
            </div>
            {feedback && (
              <span className="text-[11px] text-emerald-700 font-medium">{feedback}</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
