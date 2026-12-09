-- Version 1 of the resource sharing agreement. New versions are new rows;
-- a signed agreement keeps the version and hash it was signed on.
insert into public.agreement_texts (version, body, sha256)
select '1', b, encode(extensions.digest(b, 'sha256'), 'hex') from (select $txt$Resource Sharing Agreement (version 1)

Between the two agencies named on this agreement.

1. Purpose. Each agency shares its resource inventory with the other through EM Toolkit, so that either can find apparatus, equipment, staffing, capabilities and resources available for mutual aid during an emergency or while planning for one.

2. What is shared. Each agency's apparatus, equipment, capabilities, staffing levels and availability, and the number of its people who hold each qualification. Names, phone numbers and individual qualification records are not shared.

3. Use. The shared information is for emergency planning, response and recovery only. It is not a commitment to send any resource. Every request still goes through the usual mutual aid process, and each agency decides what it can send.

4. Accuracy. Each agency keeps its own entries as current as it reasonably can. The information is provided as is.

5. Public information requests. Each agency handles the other's information as it would its own under the Texas Public Information Act, and tells the other agency promptly of any request for it.

6. Ending the agreement. Either agency can end this agreement at any time in EM Toolkit. Sharing stops when it ends.

7. Other agreements. This agreement does not replace or change any mutual aid or interlocal agreement between the agencies.

8. Signatures. Each signer confirms that they are authorized to sign for their agency. Signing in EM Toolkit is an electronic signature: the signer's typed name and title, the email account they signed in with, the time, and the version and fingerprint of this text are recorded together.$txt$ as b) x;
