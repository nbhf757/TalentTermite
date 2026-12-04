import { portalForgotUrl } from '../lib/portal';

export default function PortalSteps({ portal }: { portal: string }) {
  return (
    <ol className="small portal-steps">
      <li>Open <a href={portalForgotUrl(portal)} target="_blank" rel="noopener noreferrer">Get Login Info</a> and enter the mobile number on the account. A reset code comes by text.</li>
      <li>On the reset page, enter the account number from that same text, the code, and a new password.</li>
      <li>Sign in and add the card under billing. Already have a login? Just sign in.</li>
    </ol>
  );
}
