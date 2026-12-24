import { z } from "zod";

const updateConceptSchema = z
  .object({
    op: z.literal("update_concept"),
    concept_id: z.string().min(1).max(80),
    title: z.string().trim().min(2).max(120).optional(),
    objective: z.string().trim().min(10).max(400).optional(),
    why: z.string().trim().min(10).max(600).optional(),
    mastery_criteria: z
      .array(z.string().trim().min(3).max(200))
      .min(1)
      .max(5)
      .optional(),
  })
  .strict();

const addConceptSchema = z
  .object({
    op: z.literal("add_concept"),
    after_concept_id: z.string().min(1).max(80).nullable().optional(),
    title: z.string().trim().min(2).max(120),
    objective: z.string().trim().min(10).max(400).optional(),
    why: z.string().trim().min(10).max(600),
    mastery_criteria: z.array(z.string().trim().min(3).max(200)).min(1).max(5),
  })
  .strict();

const removeConceptSchema = z
  .object({
    op: z.literal("remove_concept"),
    concept_id: z.string().min(1).max(80),
  })
  .strict();

export const proposalOperationsSchema = z
  .array(
    z.discriminatedUnion("op", [
      updateConceptSchema,
      addConceptSchema,
      removeConceptSchema,
    ])
  )
  .min(1)
  .max(10);

export const roadmapPatchSchema = z
  .object({ operations: proposalOperationsSchema })
  .strict();

export const proposeToolArgsSchema = z
  .object({
    summary: z.string().trim().min(5).max(300),
    operations: proposalOperationsSchema,
  })
  .strict();

export type ProposalPatch = z.infer<typeof roadmapPatchSchema>;
export type ProposalOperation = ProposalPatch["operations"][number];
