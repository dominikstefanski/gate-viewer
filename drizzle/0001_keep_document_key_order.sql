ALTER TABLE "assertion_results" ALTER COLUMN "expected" SET DATA TYPE json;--> statement-breakpoint
ALTER TABLE "assertion_results" ALTER COLUMN "actual" SET DATA TYPE json;--> statement-breakpoint
ALTER TABLE "scenarios" ALTER COLUMN "expect" SET DATA TYPE json;--> statement-breakpoint
ALTER TABLE "tool_calls" ALTER COLUMN "result" SET DATA TYPE json;--> statement-breakpoint
ALTER TABLE "trials" ALTER COLUMN "transcript" SET DATA TYPE json;--> statement-breakpoint
ALTER TABLE "trials" ALTER COLUMN "final_state" SET DATA TYPE json;