import { z } from 'zod';
import { requireThat } from '../protocol/errors.mjs';
import { addFileTools } from './files.mjs';
import { useServer } from '../integrations/mcp.mjs';
import { command } from '../integrations/process.mjs';
import { saveSkill, skillFields } from '../skills/catalog.mjs';

const vector = z.array(z.number().min(-1000).max(1000)).length(3);
const sceneItem = z.object({
  name: z.string().max(80),
  shape: z.enum(['box', 'cylinder', 'sphere', 'cone', 'rack', 'table', 'chair', 'pallet', 'conveyor']),
  size: vector,
  position: vector,
  rotation: vector.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export function createTools(ctx) {
  const definitions = [];
  const handlers = new Map();

  function add(name, description, shape, run, mutates = false) {
    if (mutates && ctx.mode === 'read') return;
    const schema = z.strictObject(shape);
    const parameters = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
    delete parameters.$schema;
    definitions.push({ type: 'function', function: { name, description, parameters } });
    handlers.set(name, { schema, run });
  }
  addFileTools(add, ctx);
  add(
    'ask_user',
    'Ask one short question when a missing decision blocks the task. Offer optional choices. Send this call alone. A reply clarifies the task and grants no permissions. Never request secrets.',
    {
      question: z.string().trim().min(1).max(600),
      options: z.array(z.string().trim().min(1).max(120)).max(6).optional(),
    },
    (args) => ctx.approvals.ask(ctx, args),
  );
  add('todo_list', 'Review the current task checklist.', {}, () => ctx.db.thread(ctx.thread.id).todos);
  add(
    'todo_update',
    'Replace the current task checklist. Keep completed steps.',
    {
      items: z.array(z.object({ text: z.string().min(1).max(300), done: z.boolean() })).max(50),
    },
    ({ items }) => {
      ctx.db.updateThread(ctx.thread.id, { todos: items });
      ctx.emit({ type: 'todos', items });
      return items;
    },
    true,
  );
  add(
    'conversation_search',
    'Find prior messages in this project only.',
    { query: z.string().min(2).max(200) },
    ({ query }) => ctx.db.search(ctx.space.id, query, ctx.scope),
  );
  if (ctx.settings.memory)
    add(
      'remember',
      'Suggest a stable user preference for this project. Skip private or personal data.',
      { note: z.string().trim().min(1).max(800) },
      async ({ note }) => {
        await ctx.approvals.decide(ctx, { kind: 'memory', detail: note });
        ctx.db.remember(ctx.space.id, note);
        return { saved: true };
      },
      true,
    );
  add('use_skill', 'Load working instructions from the catalog by id.', { id: z.string() }, ({ id }) => {
    const skill = ctx.skills.find((s) => s.id === id);
    requireThat(skill, 'Unknown skill');
    return { instructions: skill.prompt };
  });
  add(
    'create_skill',
    'Propose reusable instructions for this project when the user asks to save a skill. Each new skill requires explicit approval.',
    skillFields,
    async ({ name, prompt }) => {
      await ctx.approvals.decide(ctx, { kind: 'skill', detail: name + '\n\n' + prompt });
      const saved = saveSkill(ctx.db, ctx.space.id, { name, prompt });
      ctx.skills.push(saved);
      return { saved: true, id: saved.id, name };
    },
    true,
  );

  add(
    'scene_write',
    'Create a .scene.json 3D layout. Center positions and [width,height,depth] in metres. Y is up. Rest on floor at y=height/2. Radians. Chairs face +Z. Use detailed furniture or warehouse shapes when suitable.',
    {
      path: z.string().endsWith('.scene.json'),
      title: z.string().max(120),
      objects: z.array(sceneItem).min(1).max(300),
    },
    async ({ path, title, objects }) => {
      requireThat(
        objects.every((obj) => obj.size.every((v) => v > 0)),
        'Dimensions must be positive',
      );
      return invoke('write_text', { path, content: JSON.stringify({ title, objects }, null, 2) });
    },
    true,
  );

  if (ctx.commands.length && ctx.settings.commands) {
    add(
      'run_command',
      'Run one configured program after approval. Arguments are passed directly.',
      {
        program: z.enum(ctx.commands),
        args: z.array(z.string().max(400)).max(25),
      },
      (args) => command(ctx, args),
      true,
    );
  }
  if (ctx.settings.mcp && ctx.servers.length) {
    add(
      'mcp',
      'Omit tool to discover available capabilities. Each call goes to a connected server after approval.',
      {
        serverId: z.enum(ctx.servers.map((s) => s.id)),
        tool: z.string().optional(),
        parameters: z.record(z.string(), z.unknown()).optional(),
      },
      (args) => useServer(ctx, args),
      true,
    );
  }

  async function invoke(name, raw) {
    ctx.signal.throwIfAborted();
    const entry = handlers.get(name);
    requireThat(entry, 'Tool unavailable in this mode', 403, 'tool_disabled');
    const args = entry.schema.parse(raw);
    const path = args.path || args.paths?.[0] || args.baseline?.path;
    ctx.emit({ type: 'step', name, path, status: 'running' });
    let status = 'error';
    try {
      const result = await entry.run(args);
      status = 'done';
      return result;
    } catch (error) {
      if (error.code === 'revised' || error.code === 'declined') status = 'stopped';
      throw error;
    } finally {
      ctx.emit({ type: 'step', name, path, status });
    }
  }
  return { definitions, invoke };
}
