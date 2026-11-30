import { createFxSynth, type FxSynth } from '@/audio/fx-synth';
import { getVoiceEngine } from '@/audio/voice-engine';
import { flight } from '@/bridge/flight';
import type { MicBackendKind } from '@/bridge/mic-backend';
import { microphoneAdapter } from '@/bridge/microphone';
import type { RemoteMics, TvPartyEvent } from '@/bridge/remote-mics';
import { measureMicLatencySec } from '@/features/microphone/lib/latency-test';
import { getNoraebangSettings, subscribeNoraebangSettings } from '@/features/noraebang/settings';
import { partyTv } from '@/features/party-lobby/party-store';

import { CALIBRATION_SETTLE_MS, PhoneCalibrator } from './phone-calibration';
import { isMicSlot, type FxSound } from './protocol';

/**
 * The TV's party channel (PROTOCOL.md §13) on the `/rtc` socket: snapshots,
 * the phone remote, fun sounds and phone-started calibration. Only the TV
 * (`?tv=1`) links it, from the party host.
 */

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** A scoring beep result, in seconds, and the voice backend it was measured on. */
type BackendMeasurement = { seconds: number; backend: MicBackendKind };

/**
 * The scoring beep on the voice backend's path; then, when the TV app plays
 * the voices, its monitor beep for the singer's own loop, which only goes to
 * the flight recorder. A backend that changes during the scoring beep fails
 * it, because the result would belong to neither; one lost during the
 * monitor beep does not, as the scoring beep was all on the app.
 */
const measureOnBackend = async (
  mics: RemoteMics,
  deviceId: string,
): Promise<BackendMeasurement> => {
  const backend = mics.backendSample()?.kind;
  const output = mics.calibrationOutput();
  if (backend === undefined || output === null) {
    throw new Error('no voice backend for the beep test');
  }
  const seconds = await measureMicLatencySec(deviceId, microphoneAdapter, output);
  if (mics.backendSample()?.kind !== backend) {
    throw new Error('the voice backend changed during the beep test');
  }
  const slot = mics.slotForMicrophone(deviceId);
  if (backend === 'native' && slot !== null && mics.slotStatus(slot)?.monitored === true) {
    flight('monitor-latency', { slot, ...(await mics.measureMonitor(slot)) });
  }
  return { seconds, backend };
};

export const linkParty = (mics: RemoteMics): (() => void) => {
  let synth: FxSynth | null = null;
  const fx = (): FxSynth => {
    if (synth === null) {
      const engine = getVoiceEngine();
      synth = createFxSynth({ context: engine.context, destination: engine.output });
    }
    return synth;
  };

  /** The backend of the beep test just finished; one calibration runs at a time. */
  let measuredOn: MicBackendKind | undefined;
  const calibrator = new PhoneCalibrator({
    measure: async (deviceId) => {
      measuredOn = undefined;
      const measured = await measureOnBackend(mics, deviceId);
      measuredOn = measured.backend;
      return measured.seconds;
    },
    send: (frame) => mics.sendParty(frame),
    reportLatency: (micId, latencyMs, method) =>
      mics.reportLatency(micId, latencyMs, method, measuredOn),
    hasAudio: (slot) => mics.slotStatus(slot)?.attached === true,
    idle: () => partyTv.getState().stage.state === 'lobby',
    setTuning: (slot) => partyTv.setTuning(slot),
    settle: () => sleep(CALIBRATION_SETTLE_MS),
  });

  const playFx = (slot: number, sound: FxSound): void => {
    if (!isMicSlot(slot)) {
      return;
    }
    if (fx().play(sound)) {
      partyTv.flash(slot, sound);
    } else {
      partyTv.countDroppedFx();
    }
  };

  const onEvent = (event: TvPartyEvent): void => {
    if (event.kind === 'ready') {
      partyTv.onReady();
      return;
    }
    const { frame } = event;
    switch (frame.type) {
      case 'party':
        partyTv.setSnapshot(frame.party);
        return;
      case 'control':
        partyTv.control(frame.action);
        return;
      case 'shift-current':
        if (isMicSlot(frame.slot)) {
          partyTv.shiftCurrent(frame.slot, frame.keyOffset, frame.tempo);
        }
        return;
      case 'fx':
        playFx(frame.slot, frame.sound);
        return;
      case 'calibrate':
        if (isMicSlot(frame.slot)) {
          calibrator.run(frame.slot, frame.micId);
        }
    }
  };

  let voicesOnTv = getNoraebangSettings().voicesOnTv;
  const detach = partyTv.attachSink({
    send: (frame) =>
      mics.sendParty(frame.type === 'stage' && voicesOnTv ? { ...frame, voicesOnTv } : frame),
  });
  const unsubscribeSettings = subscribeNoraebangSettings(() => {
    const next = getNoraebangSettings().voicesOnTv;
    if (next !== voicesOnTv) {
      voicesOnTv = next;
      partyTv.onReady();
    }
  });
  const unsubscribe = mics.subscribeParty(onEvent);
  return () => {
    unsubscribeSettings();
    unsubscribe();
    detach();
  };
};
