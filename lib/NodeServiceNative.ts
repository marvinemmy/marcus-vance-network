import { NativeModules, NativeEventEmitter, Platform } from 'react-native'

const { NodeService } = NativeModules

export type NativeNodeStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export type NativeNodeState = {
  status: NativeNodeStatus
  nodeUuid: string | null
  tasksProcessed: number
}

export function startNodeService(): Promise<void> {
  if (Platform.OS !== 'android' || !NodeService) return Promise.resolve()
  return NodeService.start()
}

export function stopNodeService(): Promise<void> {
  if (Platform.OS !== 'android' || !NodeService) return Promise.resolve()
  return NodeService.stop()
}

export async function getNodeServiceState(): Promise<NativeNodeState> {
  if (Platform.OS !== 'android' || !NodeService) {
    return { status: 'disconnected', nodeUuid: null, tasksProcessed: 0 }
  }
  return NodeService.getStatus()
}

export function subscribeNodeStatus(
  onStatus: (status: NativeNodeStatus) => void,
  onTask?: (count: number) => void,
): () => void {
  if (Platform.OS !== 'android' || !NodeService) return () => {}
  const emitter = new NativeEventEmitter(NodeService)
  const subs = [
    emitter.addListener('NodeStatusChange', onStatus),
    ...(onTask ? [emitter.addListener('NodeTaskDone', onTask)] : []),
  ]
  return () => subs.forEach(s => s.remove())
}
