#!/bin/bash
cd "$(dirname "$0")"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
node --trace-deprecation massive.js "/Users/gjacquemin/Downloads/Movies/test"

exit




read -n 1 -s -r -p "Press any key to continue"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
node --trace-deprecation massive.js --video --trash --convert "/Users/gjacquemin/Downloads/Movies/test"

read -n 1 -s -r -p "Press any key to continue"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
node --trace-deprecation massive.js --video --trash --convert --force "/Users/gjacquemin/Downloads/Movies/test"

read -n 1 -s -r -p "Press any key to continue"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
node --trace-deprecation massive.js --video --trash --concatenate "/Users/gjacquemin/Downloads/Movies/test"

read -n 1 -s -r -p "Press any key to continue"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
node --trace-deprecation massive.js --video --trash --trim "5:0" "/Users/gjacquemin/Downloads/Movies/test"

read -n 1 -s -r -p "Press any key to continue"

rm -R -f /Users/gjacquemin/Downloads/Movies/test
cp -p -R "/Users/gjacquemin/Downloads/Movies/test_seed" "/Users/gjacquemin/Downloads/Movies/test"
rm "/Users/gjacquemin/Documents/Bricolages/Scripts/massive/_Users_gjacquemin_Downloads_Movies_test.json"
node --trace-deprecation massive.js --repair "/Users/gjacquemin/Downloads/Movies/test"
