/**
 * Script to register Chhattisgarh regional hospitals (SSIPMT, SSTC, AIIMS Raipur,
 * JLN Hospital & Research Centre Bhilai, and Apollo BSR Hospitals Bhilai) +
 * their active coordinator accounts + ECC P-256 identity keys in MongoDB.
 *
 * Run with: node src/scripts/addLocalHospitals.js
 */
import dotenv from 'dotenv';
dotenv.config();
import { connectDB } from '../config/db.js';
import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import { generateAndEncryptKeyPair } from '../utils/eccKeyPair.util.js';

(async () => {
  await connectDB();
  console.log('✅ Connected to MongoDB');

  const admin = await User.findOne({ role: 'PLATFORM_ADMIN' });
  if (!admin) {
    console.error('❌ No PLATFORM_ADMIN found. Run seed.js first.');
    process.exit(1);
  }

  const hospitals = [
    {
      code:        'HOS-RGR-SSIPMT',
      name:        'Shri Shankaracharya Institute of Professional Management and Technology',
      shortName:   'SSIPMT',
      email:       'admin@ssipmt.com',
      password:    'ssipmt123pass',
      phone:       '9876000001',
      street:      'Junwani Road',
      city:        'Raipur',
      state:       'Chhattisgarh',
      pincode:     '492015',
      coordinates: [81.6296, 21.2514],
      license:     'LIC-CG-SSIPMT-01',
      reg:         'REG-SSIPMT-01',
      type:        'PRIVATE',
      capabilities:['KIDNEY'],
    },
    {
      code:        'HOS-RGR-SSTC',
      name:        'Shri Shankaracharya Technical Campus',
      shortName:   'SSTC',
      email:       'admin@sstcrdvm.com',
      password:    'sstc1234pass',
      phone:       '9876000002',
      street:      'Bhilai-Charoda Road',
      city:        'Bhilai',
      state:       'Chhattisgarh',
      pincode:     '490026',
      coordinates: [81.4285, 21.2090],
      license:     'LIC-CG-SSTC-01',
      reg:         'REG-SSTC-01',
      type:        'PRIVATE',
      capabilities:['KIDNEY'],
    },
    {
      code:        'HOS-RAI-AIIMS',
      name:        'AIIMS Raipur',
      shortName:   'AIIMS Raipur',
      tradeName:   'All India Institute of Medical Sciences, Raipur',
      email:       'transplant@aiimsraipur.edu.in',
      password:    'AiimsRaipur@2026',
      phone:       '7712572240',
      street:      'Tatibandh, G.E. Road',
      city:        'Raipur',
      state:       'Chhattisgarh',
      pincode:     '492099',
      coordinates: [81.5789, 21.2561],   // [lng, lat] Tatibandh, GE Road, Raipur
      license:     'LIC-CG-AIIMS-01',
      reg:         'REG-CG-AIIMS-01',
      type:        'GOVERNMENT',
      capabilities:['KIDNEY', 'LIVER', 'HEART', 'CORNEA'],
    },
    {
      code:        'HOS-BHL-JLN09',
      name:        'JLN Hospital & Research Centre Bhilai',
      shortName:   'JLN Bhilai',
      tradeName:   'Jawaharlal Nehru Hospital and Research Centre, Sector 9',
      email:       'transplant@jlnbhilai.in',
      password:    'JlnBhilai@2026',
      phone:       '7882223456',
      street:      'Hospital Sector, Sector 9',
      city:        'Bhilai',
      state:       'Chhattisgarh',
      pincode:     '490009',
      coordinates: [81.3154, 21.1887],   // [lng, lat] Sector 9, Bhilai
      license:     'LIC-CG-JLN-09',
      reg:         'REG-CG-JLN-09',
      type:        'AUTONOMOUS',
      capabilities:['KIDNEY', 'LIVER', 'HEART', 'CORNEA'],
    },
    {
      code:        'HOS-BHL-BSR01',
      name:        'Apollo BSR Hospitals Bhilai',
      shortName:   'Apollo BSR',
      tradeName:   'Apollo BSR Superspeciality Hospital, Bhilai',
      email:       'transplant@apollobsrbhilai.in',
      password:    'ApolloBsr@2026',
      phone:       '7884085000',
      street:      'Junwani Road, Smriti Nagar',
      city:        'Bhilai',
      state:       'Chhattisgarh',
      pincode:     '490020',
      coordinates: [81.3233, 21.2162],   // [lng, lat] Junwani Rd, Smriti Nagar, Bhilai
      license:     'LIC-CG-BSR-01',
      reg:         'REG-CG-BSR-01',
      type:        'PRIVATE',
      capabilities:['KIDNEY', 'LIVER', 'HEART'],
    },
    {
      code:        'HOS-RAI-RKC01',
      name:        'Ramkrishna CARE Hospital Raipur',
      shortName:   'Ramkrishna CARE',
      tradeName:   'Ramkrishna CARE Hospitals, Aurobindo Enclave',
      email:       'transplant@ramkrishnacare.in',
      password:    'CareRaipur@2026',
      phone:       '7716165656',
      street:      'Aurobindo Enclave, Pachpedhi Naka, Dhamtari Road',
      city:        'Raipur',
      state:       'Chhattisgarh',
      pincode:     '492001',
      coordinates: [81.6537, 21.2131],   // [lng, lat] Pachpedhi Naka, Dhamtari Rd, Raipur
      license:     'LIC-CG-RKC-01',
      reg:         'REG-CG-RKC-01',
      type:        'PRIVATE',
      capabilities:['KIDNEY', 'LIVER', 'HEART', 'CORNEA'],
    },
    {
      code:        'HOS-RAI-BRAM1',
      name:        'Dr. B.R. Ambedkar Memorial Hospital Raipur',
      shortName:   'Ambedkar Mekahara',
      tradeName:   'Dr. Bhimrao Ambedkar Memorial Hospital (Mekahara), Raipur',
      email:       'transplant@ambedkarraipur.in',
      password:    'MekaharaCg@2026',
      phone:       '7712890122',
      street:      'Jail Road, Moudhapara',
      city:        'Raipur',
      state:       'Chhattisgarh',
      pincode:     '492001',
      coordinates: [81.6400, 21.2497],   // [lng, lat] Jail Road, Moudhapara, Raipur
      license:     'LIC-CG-BRAM-01',
      reg:         'REG-CG-BRAM-01',
      type:        'GOVERNMENT',
      capabilities:['KIDNEY', 'LIVER', 'CORNEA'],
    },
  ];

  for (const h of hospitals) {
    let hospDoc = await Hospital.findOne({ $or: [{ hospitalCode: h.code }, { name: h.name }] });
    if (hospDoc) {
      if (!hospDoc.geoLocation?.coordinates?.length) {
        hospDoc.geoLocation = { type: 'Point', coordinates: h.coordinates };
        await hospDoc.save();
        console.log(`✅ Backfilled coordinates for: ${h.name}`);
      } else {
        console.log(`⚠️  Hospital already exists: ${h.name}`);
      }
    } else {
      const { publicKeyPem, encryptedPrivateKey, algorithm } = generateAndEncryptKeyPair();
      hospDoc = await Hospital.create({
        hospitalCode:           h.code,
        name:                   h.name,
        tradeName:              h.tradeName || null,
        licenseNumber:          h.license,
        licenseExpiry:          new Date('2032-01-01'),
        status:                 'ACTIVE',
        region:                 'CENTRAL',
        state:                  h.state,
        geoLocation:            { type: 'Point', coordinates: h.coordinates },
        createdBy:              admin._id,
        approvedBy:             admin._id,
        approvedAt:             new Date(),
        contact:                { email: h.email, phone: h.phone },
        address:                { street: h.street, city: h.city, state: h.state, pincode: h.pincode, country: 'India' },
        hospitalType:           h.type || 'PRIVATE',
        legalDetails:           { registrationNumber: h.reg, licenseNumber: h.license },
        thota: {
          isRegistered:         true,
          regNumber:            `THOTA-${h.reg}`,
          issuingAuthority:     'NOTTO / SOTTO Chhattisgarh',
          validUntil:           new Date('2032-01-01'),
          authTypes:            ['RETRIEVAL', 'TRANSPLANT'],
          approvedOrgans:       h.capabilities || ['KIDNEY'],
        },
        transplantCapabilities: h.capabilities || ['KIDNEY'],
        identity: {
          publicKeyPem,
          encryptedPrivateKeyPem: encryptedPrivateKey,
          keyGeneratedAt:         new Date(),
          keyAlgorithm:           algorithm,
        },
      });
      console.log(`✅ Hospital created: ${h.name} (${h.coordinates[1]}, ${h.coordinates[0]})`);
    }

    const existingUser = await User.findOne({ email: h.email });
    if (existingUser) {
      let dirty = false;
      if (!existingUser.hospitalId || existingUser.hospitalName !== hospDoc.name) {
        existingUser.hospitalId   = hospDoc._id;
        existingUser.hospitalName = hospDoc.name;
        dirty = true;
      }
      if (dirty) await existingUser.save();
      console.log(`⚠️  User already exists: ${h.email}`);
    } else {
      await User.create({
        email:        h.email,
        password:     h.password,
        displayName:  `${h.shortName} Coordinator`,
        role:         'HOSPITAL_COORDINATOR',
        status:       'ACTIVE',
        hospitalId:   hospDoc._id,
        hospitalName: hospDoc.name,
      });
      console.log(`✅ User created: ${h.email} / ${h.password}`);
    }
  }

  console.log('\n🎉 Done! Credentials summary:');
  console.log('┌──────────────┬──────────────────────────────┬──────────────────┐');
  console.log('│ Hospital     │ Email                        │ Password         │');
  console.log('├──────────────┼──────────────────────────────┼──────────────────┤');
  for (const h of hospitals) {
    console.log(`│ ${h.shortName.padEnd(12)} │ ${h.email.padEnd(28)} │ ${h.password.padEnd(16)} │`);
  }
  console.log('└──────────────┴──────────────────────────────┴──────────────────┘');

  process.exit(0);
})();
