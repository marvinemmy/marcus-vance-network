import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { Platform } from 'react-native'
import { useNodeService, NodeState } from './useNodeService'
import {
  startNodeService, stopNodeService,
  subscribeNodeStatus, getNodeServiceState,
} from './NodeServiceNative'

const defaultState: NodeState = {
  status: 'disconnected',
  nodeUuid: null,
  tasksProcessed: 0,
  cpuSecondsTotal: 0,
  error: null,
}

const NodeServiceContext = createContext<NodeState>(defaultState)

// ── Android : foreground service natif ───────────────────────────────────────

function AndroidNodeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [state, setState] = useState<NodeState>(defaultState)

  useEffect(() => {
    if (!enabled) {
      stopNodeService()
      setState(s => ({ ...s, status: 'disconnected' }))
      return
    }

    startNodeService()

    // Lire l'état courant dès le montage (service peut déjà tourner)
    getNodeServiceState().then(s => {
      setState(prev => ({
        ...prev,
        status: s.status,
        nodeUuid: s.nodeUuid,
        tasksProcessed: s.tasksProcessed,
      }))
    })

    const unsub = subscribeNodeStatus(
      status => setState(s => ({ ...s, status })),
      count  => setState(s => ({ ...s, tasksProcessed: count })),
    )

    return () => { unsub() }
  }, [enabled])

  return (
    <NodeServiceContext.Provider value={state}>
      {children}
    </NodeServiceContext.Provider>
  )
}

// ── iOS / autre : hook WebSocket JS ──────────────────────────────────────────

function WsNodeProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const state = useNodeService(enabled)
  return (
    <NodeServiceContext.Provider value={state}>
      {children}
    </NodeServiceContext.Provider>
  )
}

// ── Export ────────────────────────────────────────────────────────────────────

export function NodeServiceProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  if (Platform.OS === 'android') {
    return <AndroidNodeProvider enabled={enabled}>{children}</AndroidNodeProvider>
  }
  return <WsNodeProvider enabled={enabled}>{children}</WsNodeProvider>
}

export function useNodeState(): NodeState {
  return useContext(NodeServiceContext)
}
