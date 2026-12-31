import { useEffect, useId, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../services/supabase';

interface RealtimeCallbacks {
  onActivity?: (payload: any) => void;
  onNotification?: (payload: any) => void;
  onAttendanceChange?: (payload: any) => void;
  onStudentChange?: (payload: any) => void;
  onTeacherChange?: (payload: any) => void;
}

let channelCounter = 0;

/**
 * Safe Supabase Realtime hook for the Admin Portal.
 * - Uses a unique channel name per mounted hook instance so multiple components
 *   (e.g., AdminPortal + AdminOverview) and React 18 StrictMode double-mounts
 *   never attach postgres_changes callbacks to an already-subscribed channel.
 * - Registers ALL postgres_changes handlers BEFORE calling .subscribe().
 * - Keeps latest callbacks in a ref to prevent stale closures and re-subscriptions.
 */
export function useRealtimeAdmin(callbacks: RealtimeCallbacks) {
  const [connected, setConnected] = useState(false);
  const reactId = useId();
  const callbacksRef = useRef<RealtimeCallbacks>(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setConnected(false);
      return;
    }

    const client = supabase;
    let disposed = false;
    channelCounter += 1;
    const channelName = `admin-rt-${reactId.replace(/:/g, '')}-${channelCounter}`;

    // Create channel and register ALL postgres_changes callbacks BEFORE .subscribe()
    const channel = client.channel(channelName);

    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teacher_activity_logs' },
        (payload) => {
          if (!disposed) callbacksRef.current.onActivity?.(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications' },
        (payload) => {
          if (!disposed) callbacksRef.current.onNotification?.(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_sessions' },
        (payload) => {
          if (!disposed) callbacksRef.current.onAttendanceChange?.(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_records' },
        (payload) => {
          if (!disposed) callbacksRef.current.onAttendanceChange?.(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'students' },
        (payload) => {
          if (!disposed) callbacksRef.current.onStudentChange?.(payload);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'teachers' },
        (payload) => {
          if (!disposed) callbacksRef.current.onTeacherChange?.(payload);
        }
      )
      .subscribe((status) => {
        if (!disposed) {
          setConnected(status === 'SUBSCRIBED');
        }
      });

    return () => {
      disposed = true;
      setConnected(false);
      void client.removeChannel(channel);
    };
  }, [reactId]);

  return { connected, configured: isSupabaseConfigured };
}
