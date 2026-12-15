import { z } from 'zod';

export const relativePath = z.string().min(1).refine(
  p => !p.includes('\\') && !p.startsWith('/') && !p.includes(':') && p.split('/').every(s => s !== '..' && s !== '.' && s !== ''),
  '必须是项目内的相对路径（使用 /）',
);
export const controlKinds = ['container', 'image', 'text', 'cursor', 'button', 'effect','reference'] as const;
export type ControlKind = typeof controlKinds[number];
export const controlProperties=z.object({
  active:z.boolean().optional(),visible:z.boolean().optional(),raycastTarget:z.boolean().optional(),interactable:z.boolean().optional(),showCursor:z.boolean().optional(),disableCursorEventPassthrough:z.boolean().optional(),disableKeyEventPassthrough:z.boolean().optional(),
  anchoredPositionX:z.number().finite().optional(),anchoredPositionY:z.number().finite().optional(),sizeDeltaX:z.number().finite().optional(),sizeDeltaY:z.number().finite().optional(),anchorMinX:z.number().finite().optional(),anchorMinY:z.number().finite().optional(),anchorMaxX:z.number().finite().optional(),anchorMaxY:z.number().finite().optional(),pivotX:z.number().finite().optional(),pivotY:z.number().finite().optional(),localScaleX:z.number().finite().optional(),localScaleY:z.number().finite().optional(),localRotationZ:z.number().finite().optional(),
  imageId:z.number().int().optional(),imageColor:z.tuple([z.number(),z.number(),z.number(),z.number()]).optional(),fontColor:z.tuple([z.number(),z.number(),z.number(),z.number()]).optional(),text:z.string().optional(),fontSize:z.number().positive().optional(),adaptiveFontSize:z.boolean().optional(),minimumFontSize:z.number().positive().optional(),
  prefabIndex:z.number().int().optional(),referencedPrefabIndex:z.number().int().optional(),
  enableMask:z.boolean().optional(),reverseMaskArea:z.boolean().optional(),fillType:z.enum(['Unused','Horizontal','Vertical']).optional(),fillHorizontalType:z.enum(['Left','Right']).optional(),fillVerticalType:z.enum(['Bottom','Top']).optional(),fillAmount:z.number().min(0).max(1).optional(),enableOutline:z.boolean().optional(),outlineColor:z.tuple([z.number(),z.number(),z.number(),z.number()]).optional(),bgColor:z.tuple([z.number(),z.number(),z.number(),z.number()]).optional(),
}).strict();
export type ControlProperties=z.infer<typeof controlProperties>;
export interface TemplateNode { name: string; kind: ControlKind; imageId?: number; properties?:ControlProperties;children?: TemplateNode[] }
const templateNode: z.ZodType<TemplateNode> = z.lazy(() => z.object({
  name: z.string().min(1), kind: z.enum(controlKinds), imageId: z.number().int().optional(),properties:controlProperties.optional(), children: z.array(templateNode).optional(),
}));
export const templateSchema = z.object({
  name: z.string().min(1), kind: z.enum(controlKinds), realIds: z.array(z.number().int()).default([]),
  aliases: z.array(z.string()).default([]), imageId: z.number().int().optional(),
  size: z.tuple([z.number().positive(), z.number().positive()]).default([170, 170]),
  children: z.array(templateNode).default([]),
  properties:controlProperties.optional(),
});
export interface Host { id: string; name: string; script?: string; active: boolean; kind?:ControlKind;properties?:ControlProperties;children: Host[] }
const hostSchema: z.ZodType<Host> = z.lazy(() => z.object({
  id: z.string().min(1), name: z.string().min(1), script: relativePath.optional(), active: z.boolean().default(true),kind:z.enum(controlKinds).optional(),properties:controlProperties.optional(), children: z.array(hostSchema).default([]),
}));
export const projectSchema = z.object({
  schemaVersion: z.literal(1), id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/), name: z.string().min(1),
  canvas: z.object({ width: z.number().positive().max(8192), height: z.number().positive().max(8192) }),
  hosts: z.array(hostSchema).min(1), templates: z.array(templateSchema),
  mocks: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])).default({}),
  seed: z.number().int().default(1), notes: z.array(z.string()).default([]),
  primitiveCalibration:z.object({bottomAlpha:z.number().min(0).max(1)}).optional(),
}).superRefine((p, ctx) => {
  const ids = new Set<string>();
  const visit = (h: Host) => { if (ids.has(h.id)) ctx.addIssue({code: 'custom', message: `宿主ID重复：${h.id}`}); ids.add(h.id); h.children.forEach(visit); };
  p.hosts.forEach(visit);
  const symbols = new Set<string>(); const realIds = new Set<number>();
  p.templates.forEach(t => {
    const expected:Record<string,ControlKind>={Prefab_Image:'image',Prefab_TextField:'text',Prefab_Container:'container',Prefab_CursorArea:'cursor',Prefab_Button:'button'};
    if(expected[t.name]&&expected[t.name]!==t.kind)ctx.addIssue({code:'custom',message:`${t.name} 必须使用 ${expected[t.name]} 控件类型`});
    [t.name, ...t.aliases].forEach(s => { if (symbols.has(s)) ctx.addIssue({code:'custom', message:`模板名字重复：${s}`}); symbols.add(s); });
    t.realIds.forEach(id => { if (realIds.has(id)) ctx.addIssue({code:'custom', message:`真实模板ID重复：${id}`}); realIds.add(id); });
  });
});
export type Project = z.infer<typeof projectSchema>;
export type Template = z.infer<typeof templateSchema>;
export interface ExternalInfo {
  source: string; editable: boolean; temporary: boolean; pinned: boolean;
  mode: 'project' | 'level' | 'lua';
}
export interface ProjectSummary { external?: ExternalInfo; id: string; name: string; scriptCount: number; updatedAt: string }
export interface FileEntry { path: string; bytes: number }
export interface LoadedProject { external?: ExternalInfo; project: Project; revision: string; files: FileEntry[] }
