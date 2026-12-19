import { createEditQueue } from './editQueue'

const insert = text => ({ type: 'insert_text', path: [0, 0], offset: 0, text })
const ok = revision => ({ status: 'ok', revision })
function setup() {
  const bridge = {
    edit: jest.fn(async (_, base) => ok(base + 1)),
    resync: jest.fn(async (_, base) => ok(base + 1))
  }
  const report = jest.fn()
  const queue = createEditQueue(bridge, report)
  queue.reset({ id: 1, revision: 4 })
  return { bridge, report, queue }
}

test('the ordinary bridge payload contains only content operations, id and revision', async () => {
  const { queue, bridge } = setup()
  const selection = { type: 'set_selection' }
  queue.edit(1, [selection], ['large'])
  queue.edit(2, [insert('ignore')], [])
  expect(bridge.edit).not.toHaveBeenCalled()
  await queue.edit(1, [selection, insert('a')], ['large'])
  expect(bridge.edit.mock.calls).toEqual([[1, 4, [insert('a')]]])
  expect(bridge.resync).not.toHaveBeenCalled()
})

test('flush waits for acknowledgements and coalesces edits in order under backpressure', async () => {
  const { bridge, queue } = setup()
  let release
  bridge.edit.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  queue.edit(1, [insert('a')], ['a'])
  queue.edit(1, [insert('b')], ['ba'])
  queue.edit(1, [insert('c')], ['cba'])
  const flushed = queue.flush()
  expect(bridge.edit).toHaveBeenCalledTimes(1)
  release(ok(5))
  expect(await flushed).toBe(true)
  expect(bridge.edit).toHaveBeenLastCalledWith(1, 5, [insert('b'), insert('c')])
  expect(bridge.resync).not.toHaveBeenCalled()
})

test('revision mismatch sends one current snapshot including buffered changes', async () => {
  const { bridge, queue } = setup()
  bridge.edit.mockResolvedValueOnce({ status: 'resync', revision: 3 })
  queue.edit(1, [insert('a')], ['a'])
  queue.edit(1, [insert('b')], ['ba'])
  expect(await queue.flush()).toBe(true)
  expect(bridge.resync.mock.calls).toEqual([[1, 3, ['ba']]])
  expect(bridge.edit).toHaveBeenCalledTimes(1)
  await queue.edit(1, [insert('c')], ['cba'])
  expect(bridge.edit).toHaveBeenLastCalledWith(1, 4, [insert('c')])
})

test('lost ack blocks a command until the next flush reconciles the renderer copy', async () => {
  const { bridge, queue, report } = setup()
  bridge.edit.mockRejectedValueOnce(Error('bridge disconnected'))
  queue.edit(1, [insert('a')], ['a'])
  expect(await queue.flush()).toBe(false)
  expect(report).toHaveBeenCalledWith('bridge disconnected')
  bridge.resync.mockResolvedValueOnce({ status: 'resync', revision: 5 })
  expect(await queue.flush()).toBe(true)
  expect(bridge.resync).toHaveBeenLastCalledWith(1, 5, ['a'])
})

test('late responses cannot resync or advance the next document', async () => {
  const { bridge, queue } = setup()
  bridge.edit.mockResolvedValueOnce({ status: 'resync', revision: 7 })
  const first = queue.edit(1, [insert('a')], ['a'])
  queue.reset({ id: 2, revision: 10 })
  expect(await first).toBe(false)
  expect(bridge.resync).not.toHaveBeenCalled()
  await queue.edit(2, [insert('b')], ['b'])
  expect(bridge.edit).toHaveBeenLastCalledWith(2, 10, [insert('b')])
})
