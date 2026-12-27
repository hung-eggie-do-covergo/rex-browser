import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const rex = (...args) => promisify(execFile)('rex', args, { timeout: 10_000 }).then(({ stdout }) => stdout)
let last

/** Opens a link on a device through Rex: the one named, else the last one used, else the one that connected last. */
export async function openOn(link, wanted) {
  const listed = JSON.parse(await rex('client', 'ls', '--json').catch(() => { throw new Error('Rex is not running here') }))
  const devices = (listed.clients ?? listed).filter(({ connection_state, info }) => connection_state === 'connected' && info?.label)
    .sort((a, b) => b.connected_at.localeCompare(a.connected_at))
  const plain = text => text.toLowerCase().replaceAll('’', "'")
  const device = wanted ? devices.find(({ client_id, info }) => client_id.endsWith(wanted) || plain(info.label).includes(plain(wanted)))
    : devices.find(({ info }) => info.label === last) ?? devices[0]
  if (!device) throw new Error(wanted ? `${wanted} is not connected to Rex` : 'No device is connected to Rex')
  await rex('-C', device.client_id, 'do', 'client.url.open', `url=${link}`).catch(() => { throw new Error(`Rex couldn't open it on ${device.info.label}. Is Remote Control on there?`) })
  last = device.info.label
  return last
}
