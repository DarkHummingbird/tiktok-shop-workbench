/* china-luo/ImageStudioRemasteredVersion @ d3622ac, generationProjects.ts. MIT.
   Structural types adapt to Shop's SQLite records; validation body is upstream. */
type GenerationProject = { id: string };
type TaskRecord = { category?: { projectId: string; projectSlotId: string }; status: string; outputImages: string[] };
export function canSelectProjectFinal(project: GenerationProject, task: TaskRecord, imageId: string): boolean {
  return (
    task.category?.projectId === project.id &&
    Boolean(task.category.projectSlotId) &&
    task.status === 'done' &&
    task.outputImages.includes(imageId)
  )
}
